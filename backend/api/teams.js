const router = require('express').Router()
const crypto = require('node:crypto')
const sqlite = require('sqlite3')
const path = require('node:path')
const { promisify } = require('node:util')
const { requireAuth } = require('../middleware/authMiddleware')
const { dbGet, dbAll } = require('../database')
const { currentPeriod } = require('./apiKeys')
const { wallet } = require('./credits')
const fail = (status, message) => { throw Object.assign(new Error(message), { status }) }
const managers = ['owner','admin']
const roles = ['admin','developer','viewer']
const wrap = fn => async (req,res) => {
  try { res.json(await fn(req)) } catch (e) {
    const status = e.status || (e.code === 'SQLITE_CONSTRAINT' ? 409 : 503)
    res.status(status).json({ error: e.status ? e.message : status === 409 ? 'Already exists' : 'Team service unavailable' })
  }
}
router.use(requireAuth,(req,res,next) => { res.set('Cache-Control','private, no-store'); next() })

router.get('/',wrap(async req => ({
  teams: await dbAll('SELECT o.id,o.name,m.role FROM organizations o JOIN org_members m ON m.org=o.id WHERE m.user=? ORDER BY o.id',[req.user.id]),
  invitations: await dbAll(`SELECT i.id,o.name,i.role,i.expires FROM org_invites i JOIN organizations o ON i.org=o.id
    JOIN users u ON lower(u.email)=i.email WHERE u.id=? AND u.email_verified=1 AND i.expires>?`,[req.user.id,Date.now()])
})))
router.get('/:id',wrap(async req => {
  const org = Number(req.params.id)
  const team = await dbGet('SELECT o.*,m.role FROM organizations o JOIN org_members m ON o.id=m.org WHERE o.id=? AND m.user=?',[org,req.user.id])
  if (!team) fail(404,'Organization unavailable')
  const period = currentPeriod()
  return { team, period, available: (await wallet(team.owner)).available,
    members: await dbAll(`SELECT u.id,u.name,m.role,m.cap,(SELECT COALESCE(sum(c.spent),0) FROM org_costs c JOIN org_projects p ON p.id=c.project WHERE p.org=m.org AND c.member=u.id AND period=?) AS spent
      FROM org_members m JOIN users u ON u.id=m.user WHERE org=?`,[period,org]),
    projects: await dbAll(`SELECT p.id,p.name,COALESCE(sum(c.spent),0) AS spent,
      (SELECT cap FROM org_project_limits WHERE project=p.id) AS cap,
      (SELECT COALESCE(sum(h.cost),0) FROM api_holds h JOIN org_keys k ON k.key_id=h.key_id WHERE k.project=p.id AND h.period=?) AS held
      FROM org_projects p LEFT JOIN org_costs c ON c.project=p.id AND c.period=? WHERE p.org=? GROUP BY p.id`,[period,period,org]),
    statement: await dbAll(`SELECT c.period,c.project,c.member,c.spent FROM org_costs c JOIN org_projects p ON c.project=p.id
      WHERE p.org=? AND c.period>=strftime('%Y-%m','now','start of month','-11 months') ORDER BY c.period DESC,c.project,c.member`,[org]),
    keys: await dbAll('SELECT k.id,k.key_prefix,k.name,k.revoked,k.blocked,t.member,t.project FROM api_keys k JOIN org_key_context t ON t.key_id=k.id WHERE t.org=? ORDER BY k.revoked,k.id DESC LIMIT 100',[org]),
    invitations: managers.includes(team.role) ? await dbAll('SELECT id,email,role FROM org_invites WHERE org=? AND expires>?',[org,Date.now()]) : [],
    events: await dbAll('SELECT actor,action,detail,at FROM org_events WHERE org=? ORDER BY id DESC LIMIT 50',[org]) }
}))

// Dedicated connection keeps concurrent requests outside this transaction.
router.post('/',wrap(async req => {
  const conn = new sqlite.Database(path.join(__dirname,'../database.sqlite'))
  conn.configure('busyTimeout',5000)
  const run = promisify(conn.run.bind(conn)), get = promisify(conn.get.bind(conn))
  try {
    await run('BEGIN IMMEDIATE')
    const { action, target, role, cap } = req.body || {}
    const user = req.user.id
    const name = String(req.body?.name || '').trim().slice(0,80)
    let org = Number(req.body?.org), detail = '', key
    const id = async () => (await get('SELECT last_insert_rowid() AS id')).id
    if (action === 'create') {
      if (!name) fail(400,'Enter an organization name')
      await run('INSERT INTO organizations(name,owner) VALUES(?,?)',[name,user])
      org = await id()
      await run("INSERT INTO org_members VALUES(?,?,'owner',NULL)",[org,user])
      detail = name
    } else if (action === 'accept') {
      const invite = await get(`SELECT i.* FROM org_invites i JOIN users u ON lower(u.email)=i.email WHERE i.id=? AND u.id=? AND u.email_verified=1 AND i.expires>?`,[target,user,Date.now()])
      if (!invite) fail(404,'Invitation expired or unavailable for this account')
      org = invite.org
      await run('INSERT INTO org_members VALUES(?,?,?,NULL)',[org,user,invite.role])
      await run('DELETE FROM org_invites WHERE id=?',[target])
      detail = invite.role
    } else {
      const member = await get('SELECT m.role,o.owner FROM org_members m JOIN organizations o ON m.org=o.id WHERE m.org=? AND m.user=?',[org,user])
      if (!member) fail(404,'Organization unavailable')
      const manager = managers.includes(member.role)
      if (!manager && !(member.role === 'developer' && ['key','revoke'].includes(action))) fail(403,'Insufficient team permissions')
      if (action === 'project') {
        if (!name) fail(400,'Enter a project name')
        await run('INSERT INTO org_projects(org,name) VALUES(?,?)',[org,name])
        detail = name
      } else if (action === 'projectBudget') {
        if (!await get('SELECT id FROM org_projects WHERE org=? AND id=?',[org,target])) fail(404,'Project unavailable')
        if (cap === null) await run('DELETE FROM org_project_limits WHERE project=?',[target])
        else {
          if (!Number.isSafeInteger(cap) || cap < 0 || cap > 10000000) fail(400,'Invalid project budget')
          await run('INSERT INTO org_project_limits VALUES(?,?) ON CONFLICT(project) DO UPDATE SET cap=excluded.cap',[target,cap])
        }
        detail = 'Project #'+target+' · budget '+(cap ?? 'unlimited')
      } else if (action === 'invite') {
        const email = String(req.body.email || '').trim().toLowerCase()
        if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !roles.includes(role) || (role==='admin' && member.role!=='owner')) fail(400,'Invalid invite role or email')
        if (await get('SELECT 1 FROM org_members m JOIN users u ON m.user=u.id WHERE m.org=? AND lower(u.email)=?',[org,email])) fail(409,'Already a member')
        await run('DELETE FROM org_invites WHERE org=? AND email=? AND expires<=?',[org,email,Date.now()])
        await run('INSERT INTO org_invites(org,email,role,expires) VALUES(?,?,?,?)',[org,email,role,Date.now()+7*86400000])
        detail = 'Invitation #' + await id() + ' · ' + role
      } else if (action === 'withdraw') {
        const invite = await get('SELECT role FROM org_invites WHERE id=? AND org=?',[target,org])
        if (!invite || (invite.role==='admin' && member.role!=='owner')) fail(403,'Invitation unavailable')
        await run('DELETE FROM org_invites WHERE id=? AND org=?',[target,org])
        detail = 'Invitation #' + target
      } else if (['member','remove'].includes(action)) {
        const old = await get('SELECT role,cap FROM org_members WHERE org=? AND user=?',[org,target])
        if (!old || old.role==='owner' || (member.role!=='owner' && (old.role==='admin' || role==='admin'))) fail(403,'Member cannot be changed')
        if (action==='member' && (!roles.includes(role) || !(cap===null || (Number.isSafeInteger(cap) && cap>=0 && cap<=10000000)))) fail(400,'Invalid role or credit budget')
        if (action==='remove' || role==='viewer') await run('UPDATE api_keys SET revoked=1 WHERE id IN (SELECT key_id FROM org_key_context WHERE org=? AND member=?)',[org,target])
        if (action==='remove') await run('DELETE FROM org_members WHERE org=? AND user=?',[org,target])
        else await run('UPDATE org_members SET role=?,cap=? WHERE org=? AND user=?',[role,cap,org,target])
        detail = 'Member #' + target + (action==='member' ? ' · '+role+' · budget '+(cap??'unlimited') : '')
      } else if (action==='key') {
        if (!name || !await get('SELECT id FROM org_projects WHERE org=? AND id=?',[org,target])) fail(400,'Select a project and key name')
        if ((await get('SELECT COUNT(*) AS n FROM org_key_context t JOIN api_keys k ON t.key_id=k.id WHERE org=? AND revoked=0',[org])).n>=100) fail(409,'Organization key limit reached')
        key = 'sk_live_'+crypto.randomBytes(24).toString('hex')
        await run('INSERT INTO api_keys(user_id,name,key_hash,key_prefix) VALUES(?,?,?,?)',[member.owner,name,crypto.createHash('sha256').update(key).digest('hex'),key.slice(0,16)+'…'])
        const keyId = await id()
        await run('INSERT INTO org_keys VALUES(?,?,?)',[keyId,target,user])
        await run('INSERT INTO api_credit_keys VALUES(?)',[keyId])
        detail = 'Key #'+keyId+' · project #'+target
      } else if (action==='revoke') {
        const found = await get('SELECT member FROM org_key_context WHERE org=? AND key_id=?',[org,target])
        if (!found || (!manager && found.member!==user)) fail(403,'Key unavailable')
        await run('UPDATE api_keys SET revoked=1 WHERE id=?',[target])
        detail = 'Key #'+target
      } else fail(400,'Unknown team action')
    }
    await run('INSERT INTO org_events(org,actor,action,detail,at) VALUES(?,?,?,?,?)',[org,user,action,detail,Date.now()])
    await run('COMMIT')
    return { org, key }
  } catch (err) {
    await run('ROLLBACK').catch(()=>{})
    throw err
  } finally { await promisify(conn.close.bind(conn))() }
}))
module.exports = router
