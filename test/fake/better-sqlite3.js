// better-sqlite3's calls over Node's own SQLite, so the engine runs in the tests without the native module built for Electron
const { DatabaseSync } = require('node:sqlite')
module.exports = class Database {
  constructor(file) { this.db = new DatabaseSync(file); this.deep = 0 }
  prepare(sql) {
    const s = this.db.prepare(sql)
    if (s.setAllowUnknownNamedParameters) s.setAllowUnknownNamedParameters(true)
    const row = (r) => { if (r) for (const k in r) if (r[k] instanceof Uint8Array) r[k] = Buffer.from(r[k]); return r }
    return { run: (...a) => s.run(...a), get: (...a) => row(s.get(...a)), all: (...a) => s.all(...a).map(row), iterate: (...a) => s.iterate(...a) }
  }
  exec(sql) { this.db.exec(sql); return this }
  pragma(q, o) { const r = this.db.prepare(`pragma ${q}`).all(); return o?.simple ? r[0] && Object.values(r[0])[0] : r }
  function(name, o, fn) { this.db.function(name, o, fn) }
  transaction(fn) {
    return (...a) => {
      const n = `t${this.deep++}`
      this.db.exec(`savepoint ${n}`)
      try { const r = fn(...a); this.db.exec(`release ${n}`); return r } catch (e) { this.db.exec(`rollback to ${n}; release ${n}`); throw e } finally { this.deep-- }
    }
  }
  close() { this.db.close() }
}
