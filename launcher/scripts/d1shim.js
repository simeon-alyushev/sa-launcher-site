// Минимальная имитация Cloudflare D1 поверх встроенного SQLite (node:sqlite) — для тестов бэкенда. D1 и это — один и тот же SQLite.
const { DatabaseSync } = require('node:sqlite');
module.exports = function makeD1(schemaSql) {
  const db = new DatabaseSync(':memory:'); db.exec(schemaSql);
  const clean = a => a.map(x => { if (x === undefined || typeof x === 'boolean' || (typeof x === 'object' && x !== null)) throw new Error('D1: недопустимый параметр ' + typeof x); return x; });
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, clean(a)),
    first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
    all: async () => ({ results: db.prepare(sql).all(...args).map(r => ({ ...r })) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    _run: () => db.prepare(sql).run(...args)
  });
  return { prepare: sql => stmt(sql), batch: async list => { db.exec('BEGIN'); try { const out = list.map(s => ({ meta: { changes: Number(s._run().changes) } })); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } }, _db: db, dump: () => ['users', 'revoked', 'audit', 'config', 'config_history', 'test_accounts', 'ratelimit', 'community_packs', 'community_reports'].map(t => JSON.stringify(db.prepare('SELECT * FROM ' + t).all())).join('\n') };
};
