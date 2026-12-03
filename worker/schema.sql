-- Схема D1 для бэкенда Voxlin. Применение:  npm run db:init   (идемпотентно: можно запускать повторно при обновлениях)
CREATE TABLE IF NOT EXISTS users (uuid TEXT PRIMARY KEY, name TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, version TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS revoked (uuid TEXT PRIMARY KEY, valid_after INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}');
CREATE INDEX IF NOT EXISTS audit_at ON audit(at);
CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL, rev INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS config_history (key TEXT NOT NULL, rev INTEGER NOT NULL, value TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (key, rev));
CREATE TABLE IF NOT EXISTS test_accounts (id TEXT PRIMARY KEY, nick TEXT NOT NULL, code_hash TEXT NOT NULL UNIQUE, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS test_exp ON test_accounts(expires_at);
CREATE TABLE IF NOT EXISTS ratelimit (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS community_packs (id TEXT PRIMARY KEY, author TEXT NOT NULL, author_name TEXT NOT NULL, title TEXT NOT NULL, search TEXT NOT NULL DEFAULT '', descr TEXT NOT NULL DEFAULT '', mc_version TEXT NOT NULL, loader TEXT NOT NULL, items TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')), reject_reason TEXT NOT NULL DEFAULT '', downloads INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS cp_status ON community_packs(status, created_at);
CREATE INDEX IF NOT EXISTS cp_author ON community_packs(author);
CREATE TABLE IF NOT EXISTS community_reports (pack_id TEXT NOT NULL, reporter TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (pack_id, reporter));
