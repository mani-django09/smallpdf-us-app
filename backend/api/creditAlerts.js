module.exports = async function creditAlerts({ dbAll, dbRun }, transport, from) {
  const rows = await dbAll(`SELECT p.user_id,u.email,w.balance FROM api_billing_prefs p
    JOIN users u ON u.id=p.user_id JOIN api_wallets w ON w.user_id=u.id
    WHERE notify=1 AND alerted=0 AND retry_at<=? AND u.email_verified=1 AND u.is_banned=0
      AND w.balance<=threshold LIMIT 25`, [Date.now()])
  if (!rows.length) return
  const smtp = transport()
  for (const row of rows) {
    const now = Date.now()
    const lock = await dbRun(`UPDATE api_billing_prefs SET alerted=1,retry_at=?
      WHERE user_id=? AND notify=1 AND alerted=0 AND retry_at<=?
      AND threshold>=(SELECT balance FROM api_wallets WHERE user_id=?)`, [now + 86400000, row.user_id, now, row.user_id])
    if (!lock.changes) continue
    try {
      await smtp.sendMail({ from, to: row.email, subject: 'Developer API credit balance is low',
        text: 'Your API wallet has ' + row.balance + ' credits. Review usage or top up at https://smallpdf.us/account/api/#billing' })
    } catch {
      await dbRun('UPDATE api_billing_prefs SET alerted=0,retry_at=? WHERE user_id=?', [now + 900000, row.user_id])
    }
  }
}
