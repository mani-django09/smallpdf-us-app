// Shared by the standalone migration and the API/worker startup sequence.
async function initUsersTable(run, all) {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      name                  TEXT NOT NULL,
      email                 TEXT UNIQUE NOT NULL COLLATE NOCASE,
      password_hash         TEXT NOT NULL,
      avatar                TEXT,

      -- Plan (free / pro / enterprise)
      plan                  TEXT NOT NULL DEFAULT 'free',
      plan_expires_at       DATETIME,
      razorpay_subscription_id TEXT,

      -- Email verification
      email_verified        INTEGER NOT NULL DEFAULT 0,
      email_verify_token    TEXT,
      email_verify_expires  DATETIME,

      -- Password reset
      reset_token           TEXT,
      reset_token_expires   DATETIME,

      -- Admin controls
      is_banned             INTEGER NOT NULL DEFAULT 0,
      ban_reason            TEXT,

      -- Timestamps
      created_at            DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_login_at         DATETIME,

      -- Google OAuth
      google_id             TEXT
    )
  `)
  // Existing installations may predate the plan and reminder columns.
  const columns = new Set((await all('PRAGMA table_info(users)')).map(row => row.name))
  for (const name of ['plan_expires_at', 'razorpay_subscription_id']) {
    if (columns.has(name)) continue
    try {
      await run(`ALTER TABLE users ADD COLUMN ${name} TEXT`)
    } catch (err) {
      // Another process may have migrated this column after the PRAGMA.
      if (!/duplicate column name/i.test(err.message)) throw err
    }
  }
  await run('CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)')
  await run('CREATE INDEX IF NOT EXISTS idx_users_reset_token ON users(reset_token)')
  await run('CREATE INDEX IF NOT EXISTS idx_users_verify_token ON users(email_verify_token)')
  await run('CREATE INDEX IF NOT EXISTS idx_users_rzp_sub ON users(razorpay_subscription_id)')
}

module.exports = { initUsersTable }
