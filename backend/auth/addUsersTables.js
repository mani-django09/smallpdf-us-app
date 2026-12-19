// Standalone, idempotent migration for an existing database.
const path = require('node:path')
const { promisify } = require('node:util')
const sqlite3 = require('sqlite3').verbose()
const { initUsersTable } = require('./userSchema')

const db = new sqlite3.Database(path.join(__dirname, '..', 'database.sqlite'), err => {
  if (err) {
    console.error('Could not open database:', err.message)
    process.exitCode = 1
    return
  }
  initUsersTable(promisify(db.run.bind(db)), promisify(db.all.bind(db)))
    .then(() => console.log('Users table ready'))
    .catch(error => {
      console.error('Users migration failed:', error.message)
      process.exitCode = 1
    })
    .finally(() => db.close())
})
