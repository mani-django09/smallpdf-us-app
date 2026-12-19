// Exercise the same SQLite driver as the backend, using only test databases.
const sqlite3 = require('sqlite3')
const { promisify } = require('node:util')

async function openTestDb(file = ':memory:', readOnly = false) {
  const flags = readOnly ? sqlite3.OPEN_READONLY : sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE
  const db = await new Promise((resolve, reject) => {
    const connection = new sqlite3.Database(file, flags, err => err ? reject(err) : resolve(connection))
  })
  const bind = name => promisify(db[name].bind(db))
  return {
    exec: bind('exec'),
    get: bind('get'),
    all: bind('all'),
    close: bind('close'),
    run(sql, params = []) {
      return new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
          if (err) reject(err)
          else resolve({ changes: this.changes, lastID: this.lastID })
        })
      })
    },
  }
}

module.exports = { openTestDb }
