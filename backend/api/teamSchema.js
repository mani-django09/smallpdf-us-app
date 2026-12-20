module.exports = `
CREATE TABLE IF NOT EXISTS organizations(id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS org_members(org INTEGER, user INTEGER, role TEXT NOT NULL, cap INTEGER, PRIMARY KEY(org,user));
CREATE TABLE IF NOT EXISTS org_projects(id INTEGER PRIMARY KEY, org INTEGER NOT NULL, name TEXT NOT NULL, UNIQUE(org,name));
CREATE TABLE IF NOT EXISTS org_keys(key_id INTEGER PRIMARY KEY, project INTEGER NOT NULL, member INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS org_project_keys ON org_keys(project,member);
CREATE TABLE IF NOT EXISTS org_invites(id INTEGER PRIMARY KEY, org INTEGER, email TEXT, role TEXT, expires INTEGER, UNIQUE(org,email));
CREATE TABLE IF NOT EXISTS org_events(id INTEGER PRIMARY KEY,org INTEGER,actor INTEGER,action TEXT,detail TEXT,at INTEGER);
CREATE INDEX IF NOT EXISTS org_history ON org_events(org,id);
CREATE TABLE IF NOT EXISTS org_costs(project INTEGER,member INTEGER,period TEXT,spent INTEGER,PRIMARY KEY(project,member,period));
CREATE TABLE IF NOT EXISTS org_project_limits(project INTEGER PRIMARY KEY, cap INTEGER NOT NULL CHECK(cap>=0));
CREATE TRIGGER IF NOT EXISTS org_project_budget BEFORE INSERT ON api_holds
WHEN EXISTS (
 SELECT 1 FROM org_keys k JOIN org_project_limits l ON k.project=l.project
 WHERE k.key_id=NEW.key_id AND l.cap < NEW.cost +
 (SELECT COALESCE(sum(spent),0) FROM org_costs WHERE project=k.project AND period=NEW.period) +
 (SELECT COALESCE(sum(h.cost),0) FROM api_holds h JOIN org_keys t ON h.key_id=t.key_id
  WHERE t.project=k.project AND h.period=NEW.period)
) BEGIN SELECT RAISE(ABORT,'PROJECT_LIMIT'); END;
CREATE VIEW IF NOT EXISTS org_key_context AS SELECT k.key_id,k.member,p.org,p.id AS project FROM org_keys k JOIN org_projects p ON p.id=k.project;
CREATE TRIGGER IF NOT EXISTS org_hold_limit BEFORE INSERT ON api_holds
WHEN EXISTS(SELECT 1 FROM org_keys WHERE key_id=NEW.key_id) BEGIN
 SELECT CASE WHEN NEW.cost<=0 OR NOT EXISTS(SELECT 1 FROM org_key_context k
 JOIN org_members m ON m.org=k.org AND m.user=k.member JOIN users u ON u.id=m.user
 WHERE k.key_id=NEW.key_id AND u.is_banned=0 AND m.role IN ('owner','admin','developer') AND
 (m.cap IS NULL OR m.cap>=NEW.cost+
 (SELECT COALESCE(SUM(c.spent),0) FROM org_costs c JOIN org_projects p ON p.id=c.project WHERE p.org=m.org AND c.member=m.user AND c.period=NEW.period)+
 (SELECT COALESCE(SUM(h.cost),0) FROM api_holds h JOIN org_key_context hk ON hk.key_id=h.key_id WHERE hk.org=m.org AND hk.member=m.user AND h.period=NEW.period)))
 THEN RAISE(ABORT,'ORG_LIMIT') END;
END;
CREATE TRIGGER IF NOT EXISTS org_spend BEFORE UPDATE OF settled_at ON api_holds WHEN OLD.settled_at IS NULL AND NEW.settled_at IS NOT NULL BEGIN
 INSERT INTO org_costs(project,member,period,spent) SELECT project,member,NEW.period,NEW.cost FROM org_keys WHERE key_id=NEW.key_id
 ON CONFLICT(project,member,period) DO UPDATE SET spent=spent+excluded.spent;
END;
`
