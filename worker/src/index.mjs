// SA Backend: Cloudflare Worker + D1. Маршруты — см. worker/README.md. Все изменения делает только владелец (проверяется на каждый запрос).
import { normUuid, ownerUuidFrom, verifyMinecraft, AuthError, signToken, verifyToken, auditEntry, scrub, CONFIG_SCHEMAS, ValidationError,
  genCode, normCode, validCode, sha256hex, validNick, TEST_TTL_MS, TEST_MAX_ACTIVE,
  validatePack, validReason, validPackId, PACK_MAX_PENDING, PACK_MAX_TOTAL, REPORTS_TO_HIDE } from './core.mjs';

const MAX_BODY = 32 * 1024;
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
const json = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });

async function readBody(req) {
  if (req.method === 'GET' || req.method === 'DELETE') return {};
  const len = Number(req.headers.get('content-length') || 0); if (len > MAX_BODY) throw new HttpError(413, 'toolarge');
  const txt = await req.text(); if (txt.length > MAX_BODY) throw new HttpError(413, 'toolarge');
  if (!txt) return {};
  let j; try { j = JSON.parse(txt); } catch (_) { throw new HttpError(400, 'badjson'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new HttpError(400, 'badjson');
  return j;
}

// ---- ограничение частоты (в базе: работает между экземплярами Worker) ----
async function rateHit(env, key, max, windowMs, now) {
  const r = await env.DB.prepare(`INSERT INTO ratelimit(key, window_start, n) VALUES(?1, ?2, 1)
    ON CONFLICT(key) DO UPDATE SET n = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE n + 1 END, window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END RETURNING n`).bind(key, now, windowMs).first();
  return !!r && r.n <= max;
}
const ipOf = req => (req.headers.get('cf-connecting-ip') || 'local').slice(0, 64);

// ---- сессия ----
const secretOk = env => typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 32;
async function session(req, env, now) {
  if (!secretOk(env)) throw new HttpError(503, 'unconfigured');
  const m = /^Bearer ([A-Za-z0-9_\-.]{20,700})$/.exec(req.headers.get('authorization') || ''); if (!m) throw new HttpError(401, 'unauthenticated');
  const p = await verifyToken(env.SESSION_SECRET, m[1], now); if (!p) throw new HttpError(401, 'unauthenticated');
  const rv = await env.DB.prepare('SELECT valid_after FROM revoked WHERE uuid = ?1').bind(p.sub).first();
  if (rv && p.iat * 1000 < rv.valid_after) throw new HttpError(401, 'revoked');               // выход из аккаунта отзывает все ранее выданные токены
  return { uuid: p.sub, name: p.n || '' };
}
async function owner(req, env, now) {
  const s = await session(req, env, now), o = ownerUuidFrom(env.OWNER_UUID);
  if (!o) throw new HttpError(503, 'unconfigured');                                              // OWNER_UUID не задан → владельца нет
  if (s.uuid !== o) throw new HttpError(403, 'denied');                                          // UUID сверяется с секретом при КАЖДОМ запросе
  return s;
}
async function audit(env, actor, action, target, details, now) {
  const e = auditEntry({ actor, action, target, details, now });
  await env.DB.prepare('INSERT INTO audit(at, actor, action, target, details) VALUES(?1, ?2, ?3, ?4, ?5)').bind(e.at, e.actor, e.action, e.target, JSON.stringify(e.details)).run();
}
const purgeExpired = (env, now) => env.DB.prepare('DELETE FROM test_accounts WHERE expires_at <= ?1').bind(now).run();

// ---- обработчики ----
async function login(req, env, deps, now) {
  if (!secretOk(env)) throw new HttpError(503, 'unconfigured');
  if (!(await rateHit(env, 'login:' + ipOf(req), 20, 600e3, now))) throw new HttpError(429, 'ratelimit');
  const b = await readBody(req);
  let prof; try { prof = await verifyMinecraft(b.mcToken, deps.fetch); } catch (e) { if (e instanceof AuthError) throw new HttpError(e.code === 'upstream' ? 502 : e.code === 'nolicense' ? 403 : 401, e.code); throw e; }
  const o = ownerUuidFrom(env.OWNER_UUID), isOwner = !!o && prof.uuid === o;
  // данные о пользователе — только с его согласия; для входа они не нужны
  if (b.consent === true) await env.DB.prepare(`INSERT INTO users(uuid, name, first_seen, last_seen, version) VALUES(?1, ?2, ?3, ?3, ?4) ON CONFLICT(uuid) DO UPDATE SET name = ?2, last_seen = ?3, version = ?4`).bind(prof.uuid, prof.name, now, String(b.version || '').slice(0, 20)).run();
  if (isOwner) await audit(env, prof.uuid, 'owner.login', prof.uuid, {}, now);
  return json(200, { ok: true, token: await signToken(env.SESSION_SECRET, { uuid: prof.uuid, owner: isOwner, name: prof.name }, now), owner: isOwner, uid: 'mc-' + prof.uuid });
}
async function logout(req, env, now) {
  const s = await session(req, env, now);
  await env.DB.prepare('INSERT INTO revoked(uuid, valid_after) VALUES(?1, ?2) ON CONFLICT(uuid) DO UPDATE SET valid_after = ?2').bind(s.uuid, now + 1).run();
  return json(200, { ok: true });
}
const CFG_PUBLIC = Object.keys(CONFIG_SCHEMAS);
async function readConfig(env, keys) {
  const rows = (await env.DB.prepare(`SELECT key, value, rev, updated_at FROM config WHERE key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all()).results || [], out = {};
  for (const r of rows) { try { out[r.key] = { value: JSON.parse(r.value), rev: r.rev, updatedAt: r.updated_at }; } catch (_) {} }
  return out;
}
async function publicConfig(env) {
  const c = await readConfig(env, CFG_PUBLIC), v = {}, rev = {};
  for (const k of CFG_PUBLIC) { v[k] = c[k] ? c[k].value : {}; rev[k] = c[k] ? c[k].rev : 0; }
  return json(200, { ok: true, ...v, rev }, { 'Cache-Control': 'public, max-age=60' });
}
async function ownerConfigGet(env) {
  const c = await readConfig(env, CFG_PUBLIC), out = {};
  for (const k of CFG_PUBLIC) {
    const h = ((await env.DB.prepare('SELECT rev, at, by FROM config_history WHERE key = ?1 ORDER BY rev DESC LIMIT 20').bind(k).all()).results || []).map(x => ({ rev: x.rev, at: x.at, by: x.by }));
    out[k] = { value: c[k] ? c[k].value : {}, rev: c[k] ? c[k].rev : 0, history: h };
  }
  return json(200, { ok: true, config: out });
}
async function writeConfig(env, key, value, by, now, expectRev, note) {
  const cur = await env.DB.prepare('SELECT rev FROM config WHERE key = ?1').bind(key).first(), rev = (cur ? cur.rev : 0) + 1;
  if (expectRev !== undefined && expectRev !== (cur ? cur.rev : 0)) throw new HttpError(409, 'conflict');   // кто-то изменил раньше: не затираем молча
  const s = JSON.stringify(value);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO config_history(key, rev, value, by, at) VALUES(?1, ?2, ?3, ?4, ?5)').bind(key, rev, s, by, now),
    env.DB.prepare('INSERT INTO config(key, value, rev, updated_at) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(key) DO UPDATE SET value = ?2, rev = ?3, updated_at = ?4').bind(key, s, rev, now),
    env.DB.prepare('DELETE FROM config_history WHERE key = ?1 AND rev <= ?2').bind(key, rev - 50)                         // хранится 50 последних версий
  ]);
  await audit(env, by, note, key, { rev }, now);
  return rev;
}
async function ownerConfigSet(req, env, key, now) {
  const s = await owner(req, env, now), schema = CONFIG_SCHEMAS[key]; if (!schema) throw new HttpError(404, 'unknownkey');
  const b = await readBody(req); if (b.expectRev !== undefined && !Number.isInteger(b.expectRev)) throw new HttpError(400, 'badrequest');
  const v = schema(b.value);
  const rev = await writeConfig(env, key, v, s.uuid, now, b.expectRev, 'config.set');
  return json(200, { ok: true, rev, value: v });
}
async function ownerConfigRollback(req, env, key, now) {
  const s = await owner(req, env, now); if (!CONFIG_SCHEMAS[key]) throw new HttpError(404, 'unknownkey');
  const b = await readBody(req); if (!Number.isInteger(b.rev) || b.rev < 1) throw new HttpError(400, 'badrequest');
  const h = await env.DB.prepare('SELECT value FROM config_history WHERE key = ?1 AND rev = ?2').bind(key, b.rev).first(); if (!h) throw new HttpError(404, 'norev');
  const v = CONFIG_SCHEMAS[key](JSON.parse(h.value));                                           // старое значение проверяется заново текущими правилами
  const rev = await writeConfig(env, key, v, s.uuid, now, undefined, 'config.rollback');
  return json(200, { ok: true, rev, value: v, from: b.rev });
}
async function discordAnnounce(req, env, deps, now) {
  const s = await owner(req, env, now), b = await readBody(req), text = String(b.text || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (!text || text.length > 1000) throw new HttpError(400, 'badrequest');
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_\-]+$/.test(String(env.DISCORD_WEBHOOK || ''))) throw new HttpError(503, 'unconfigured');
  let r; try { r = await deps.fetch(env.DISCORD_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text, username: 'SA Launcher', allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(8000) }); }   // allowed_mentions: ни @everyone, ни пингов
  catch (_) { throw new HttpError(502, 'upstream'); }
  if (!r.ok) throw new HttpError(502, 'upstream');
  await audit(env, s.uuid, 'discord.announce', '', { length: text.length }, now);
  return json(200, { ok: true });
}
async function testCreate(req, env, now) {
  const s = await owner(req, env, now), b = await readBody(req); await purgeExpired(env, now);
  if (!validNick(b.nick)) throw new HttpError(400, 'badnick');
  const n = await env.DB.prepare('SELECT COUNT(*) AS c FROM test_accounts WHERE expires_at > ?1').bind(now).first(); if (n.c >= TEST_MAX_ACTIVE) throw new HttpError(409, 'toomany');
  const code = genCode(), id = [...crypto.getRandomValues(new Uint8Array(4))].map(x => x.toString(16).padStart(2, '0')).join(''), exp = now + TEST_TTL_MS;   // срок задаёт сервер, клиент повлиять не может
  await env.DB.prepare('INSERT INTO test_accounts(id, nick, code_hash, note, created_at, expires_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6)').bind(id, b.nick, await sha256hex(normCode(code)), String(b.note || '').slice(0, 80), now, exp).run();
  await audit(env, s.uuid, 'testaccount.create', id, { nick: b.nick, expiresAt: exp }, now);
  return json(200, { ok: true, id, nick: b.nick, code, expiresAt: exp });     // код показывается один раз; в базе только его хэш
}
async function testList(req, env, now) {
  await owner(req, env, now); await purgeExpired(env, now);
  const rows = (await env.DB.prepare('SELECT id, nick, note, created_at, expires_at FROM test_accounts ORDER BY created_at DESC LIMIT 50').all()).results || [];
  return json(200, { ok: true, accounts: rows.map(r => ({ id: r.id, nick: r.nick, note: r.note, createdAt: r.created_at, expiresAt: r.expires_at })) });
}
async function testDelete(req, env, id, now) {
  const s = await owner(req, env, now); if (!/^[0-9a-f]{8}$/.test(id)) throw new HttpError(400, 'badrequest');
  const r = await env.DB.prepare('DELETE FROM test_accounts WHERE id = ?1').bind(id).run(); await audit(env, s.uuid, 'testaccount.delete', id, {}, now);
  return json(200, { ok: true, removed: (r.meta && r.meta.changes) || 0 });
}
// Публично: по коду. Ответ на «нет такого», «просрочен» и «удалён» одинаков — чтобы код нельзя было «прощупать».
async function testRedeem(req, env, now) {
  if (!(await rateHit(env, 'tc:' + ipOf(req), 20, 600e3, now))) throw new HttpError(429, 'ratelimit');
  const b = await readBody(req); await purgeExpired(env, now);
  if (!validCode(b.code)) throw new HttpError(404, 'invalid');
  const r = await env.DB.prepare('SELECT nick, expires_at FROM test_accounts WHERE code_hash = ?1 AND expires_at > ?2').bind(await sha256hex(normCode(b.code)), now).first();
  if (!r) throw new HttpError(404, 'invalid');
  return json(200, { ok: true, nick: r.nick, expiresAt: r.expires_at });
}
async function ownerStats(req, env, now) {
  await owner(req, env, now); await purgeExpired(env, now);
  const c = async sql => (await env.DB.prepare(sql).first()).c;
  return json(200, { ok: true, users: await c('SELECT COUNT(*) AS c FROM users'), audits: await c('SELECT COUNT(*) AS c FROM audit'), testAccounts: await c(`SELECT COUNT(*) AS c FROM test_accounts WHERE expires_at > ${Number(now)}`), time: now });
}
async function ownerAudit(req, env, url, now) {
  await owner(req, env, now); const lim = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit')) || 50));
  const rows = (await env.DB.prepare('SELECT at, actor, action, target, details FROM audit ORDER BY id DESC LIMIT ?1').bind(lim).all()).results || [];
  return json(200, { ok: true, entries: rows.map(r => { let d = {}; try { d = JSON.parse(r.details); } catch (_) {} return { at: r.at, actor: r.actor, action: r.action, target: r.target, details: scrub(d) }; }) });
}

// ---- SA Community ----
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join('');
const packOut = (r, full) => { const o = { id: r.id, title: r.title, desc: r.descr, mcVersion: r.mc_version, loader: r.loader, author: r.author_name, downloads: r.downloads, status: r.status, createdAt: r.created_at };
  if (full) { try { o.items = JSON.parse(r.items); } catch (_) { o.items = []; } o.itemCount = o.items.length; } else { try { o.itemCount = JSON.parse(r.items).length; } catch (_) { o.itemCount = 0; } }
  if (r.reject_reason) o.rejectReason = r.reject_reason; return o; };
async function optSession(req, env, now) { if (!req.headers.get('authorization')) return null; try { return await session(req, env, now); } catch (_) { return null; } }
async function packList(req, env, url, now) {
  const q = String(url.searchParams.get('q') || '').slice(0, 40).replace(/[%_\\]/g, ' ').trim(), sort = url.searchParams.get('sort') === 'popular' ? 'downloads DESC, created_at DESC' : 'created_at DESC';
  const ver = String(url.searchParams.get('version') || ''), loader = String(url.searchParams.get('loader') || ''), page = Math.max(0, Math.min(500, parseInt(url.searchParams.get('page')) || 0)), PS = 20;
  const where = ["status = 'approved'"], args = [];
  if (q) { where.push("search LIKE ? ESCAPE '\\'"); args.push('%' + q.toLowerCase() + '%'); }
  if (/^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(ver)) { where.push('mc_version = ?'); args.push(ver); }
  if (['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'].includes(loader)) { where.push('loader = ?'); args.push(loader); }
  const rows = (await env.DB.prepare(`SELECT * FROM community_packs WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT ${PS + 1} OFFSET ${page * PS}`).bind(...args).all()).results || [];
  return json(200, { ok: true, packs: rows.slice(0, PS).map(r => packOut(r)), more: rows.length > PS, page }, { 'Cache-Control': 'public, max-age=30' });
}
async function packGet(req, env, id, now) {
  const r = await env.DB.prepare('SELECT * FROM community_packs WHERE id = ?1').bind(id).first(); if (!r) throw new HttpError(404, 'notfound');
  if (r.status !== 'approved') { const s = await optSession(req, env, now), o = ownerUuidFrom(env.OWNER_UUID); if (!s || (s.uuid !== r.author && !(o && s.uuid === o))) throw new HttpError(404, 'notfound'); }   // чужие непроверенные сборки не видны
  return json(200, { ok: true, pack: packOut(r, true) }, r.status === 'approved' ? { 'Cache-Control': 'public, max-age=30' } : {});
}
async function packMine(req, env, now) {
  const s = await session(req, env, now), rows = (await env.DB.prepare('SELECT * FROM community_packs WHERE author = ?1 ORDER BY created_at DESC LIMIT 50').bind(s.uuid).all()).results || [];
  return json(200, { ok: true, packs: rows.map(r => packOut(r)) });
}
async function packCreate(req, env, now) {
  const s = await session(req, env, now); if (!s.name) throw new HttpError(403, 'noname');                  // имя автора берётся из подтверждённого Mojang-профиля; офлайн/Ely без него не публикуют
  if (!(await rateHit(env, 'cpub:' + s.uuid, 5, 3600e3, now))) throw new HttpError(429, 'ratelimit');
  const v = validatePack(await readBody(req));
  const c = await env.DB.prepare("SELECT COUNT(*) AS n, SUM(status = 'pending') AS p FROM community_packs WHERE author = ?1").bind(s.uuid).first();
  if ((c.p || 0) >= PACK_MAX_PENDING) throw new HttpError(409, 'toomanypending'); if (c.n >= PACK_MAX_TOTAL) throw new HttpError(409, 'toomany');
  const id = newId();
  await env.DB.prepare("INSERT INTO community_packs(id, author, author_name, title, search, descr, mc_version, loader, items, status, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, ?10, ?5, ?6, ?7, ?8, 'pending', ?9, ?9)").bind(id, s.uuid, s.name, v.title, v.desc, v.mcVersion, v.loader, JSON.stringify(v.items), now, (v.title + ' ' + s.name).toLowerCase()).run();
  return json(200, { ok: true, id, status: 'pending' });                                                  // в списке появится только после одобрения владельцем
}
async function packDownload(req, env, id, now) {
  if (!validPackId(id)) throw new HttpError(400, 'badrequest');
  if (!(await rateHit(env, 'cdl:' + ipOf(req) + ':' + id, 1, 86400e3, now))) return json(200, { ok: true, counted: false });   // один счётчик на IP и сборку в сутки
  const r = await env.DB.prepare("UPDATE community_packs SET downloads = downloads + 1 WHERE id = ?1 AND status = 'approved'").bind(id).run();
  return json(200, { ok: true, counted: !!(r.meta && r.meta.changes) });
}
async function packReport(req, env, id, now) {
  const s = await session(req, env, now); if (!validPackId(id)) throw new HttpError(400, 'badrequest');
  if (!(await rateHit(env, 'crep:' + s.uuid, 10, 3600e3, now))) throw new HttpError(429, 'ratelimit');
  const b = await readBody(req); if (!validReason(b.reason)) throw new HttpError(400, 'badreason');
  const r = await env.DB.prepare('SELECT author, status FROM community_packs WHERE id = ?1').bind(id).first(); if (!r || r.status !== 'approved') throw new HttpError(404, 'notfound');
  if (r.author === s.uuid) throw new HttpError(400, 'own');
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO community_reports(pack_id, reporter, reason, at) VALUES(?1, ?2, ?3, ?4)').bind(id, s.uuid, b.reason, now).run();
  if (!(ins.meta && ins.meta.changes)) return json(200, { ok: true, duplicate: true });                    // от одного игрока жалоба учитывается один раз
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM community_reports WHERE pack_id = ?1').bind(id).first()).n;
  await env.DB.prepare('UPDATE community_packs SET reports = ?2 WHERE id = ?1').bind(id, n).run();
  let hidden = false;
  if (n >= REPORTS_TO_HIDE) { await env.DB.prepare("UPDATE community_packs SET status = 'pending', updated_at = ?2 WHERE id = ?1 AND status = 'approved'").bind(id, now).run(); hidden = true; await audit(env, 'system', 'community.autohide', id, { reports: n }, now); }
  return json(200, { ok: true, hidden });
}
async function packDelete(req, env, id, now) {
  const s = await session(req, env, now); if (!validPackId(id)) throw new HttpError(400, 'badrequest');
  const r = await env.DB.prepare('SELECT author FROM community_packs WHERE id = ?1').bind(id).first(); if (!r) throw new HttpError(404, 'notfound');
  const o = ownerUuidFrom(env.OWNER_UUID), isOwner = !!o && s.uuid === o;
  if (r.author !== s.uuid && !isOwner) throw new HttpError(403, 'denied');
  await env.DB.batch([env.DB.prepare('DELETE FROM community_reports WHERE pack_id = ?1').bind(id), env.DB.prepare('DELETE FROM community_packs WHERE id = ?1').bind(id)]);
  if (isOwner && r.author !== s.uuid) await audit(env, s.uuid, 'community.remove', id, { author: r.author }, now);
  return json(200, { ok: true });
}
async function ownerQueue(req, env, now) {
  await owner(req, env, now);
  const rows = (await env.DB.prepare("SELECT * FROM community_packs WHERE status = 'pending' ORDER BY reports DESC, created_at ASC LIMIT 50").all()).results || [];
  return json(200, { ok: true, packs: rows.map(r => ({ ...packOut(r, true), reports: r.reports })) });
}
async function ownerDecide(req, env, id, approve, now) {
  const s = await owner(req, env, now); if (!validPackId(id)) throw new HttpError(400, 'badrequest');
  const b = approve ? {} : await readBody(req), why = String(b.reason || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120);
  const r = await env.DB.prepare("UPDATE community_packs SET status = ?2, reject_reason = ?3, reports = 0, updated_at = ?4 WHERE id = ?1 AND status = 'pending'").bind(id, approve ? 'approved' : 'rejected', approve ? '' : why, now).run();
  if (!(r.meta && r.meta.changes)) throw new HttpError(404, 'notpending');
  await env.DB.prepare('DELETE FROM community_reports WHERE pack_id = ?1').bind(id).run();
  await audit(env, s.uuid, approve ? 'community.approve' : 'community.reject', id, approve ? {} : { reason: why }, now);
  return json(200, { ok: true, status: approve ? 'approved' : 'rejected' });
}

export async function handle(req, env, deps = {}) {
  const now = deps.now ? deps.now() : Date.now(); deps = { fetch: deps.fetch || globalThis.fetch };
  try {
    const url = new URL(req.url), p = url.pathname.replace(/\/+$/, ''), m = req.method; let g;
    if (m === 'GET' && p === '/v1/config') return await publicConfig(env);
    if (m === 'POST' && p === '/v1/auth/login') return await login(req, env, deps, now);
    if (m === 'POST' && p === '/v1/auth/logout') return await logout(req, env, now);
    if (m === 'POST' && p === '/v1/testaccount/redeem') return await testRedeem(req, env, now);
    if (m === 'GET' && p === '/v1/owner/ping') { await owner(req, env, now); return json(200, { ok: true, owner: true }); }
    if (m === 'GET' && p === '/v1/owner/stats') return await ownerStats(req, env, now);
    if (m === 'GET' && p === '/v1/owner/audit') return await ownerAudit(req, env, url, now);
    if (m === 'GET' && p === '/v1/owner/config') { await owner(req, env, now); return await ownerConfigGet(env); }
    if ((g = /^\/v1\/owner\/config\/([a-z]{1,20})$/.exec(p)) && m === 'PUT') return await ownerConfigSet(req, env, g[1], now);
    if ((g = /^\/v1\/owner\/config\/([a-z]{1,20})\/rollback$/.exec(p)) && m === 'POST') return await ownerConfigRollback(req, env, g[1], now);
    if (m === 'POST' && p === '/v1/owner/discord/announce') return await discordAnnounce(req, env, deps, now);
    if (m === 'GET' && p === '/v1/owner/testaccounts') return await testList(req, env, now);
    if (m === 'POST' && p === '/v1/owner/testaccounts') return await testCreate(req, env, now);
    if ((g = /^\/v1\/owner\/testaccounts\/([0-9a-f]{8})$/.exec(p)) && m === 'DELETE') return await testDelete(req, env, g[1], now);
    if (m === 'GET' && p === '/v1/community/packs') return await packList(req, env, url, now);
    if (m === 'POST' && p === '/v1/community/packs') return await packCreate(req, env, now);
    if (m === 'GET' && p === '/v1/community/mine') return await packMine(req, env, now);
    if ((g = /^\/v1\/community\/packs\/([0-9a-f]{12})$/.exec(p))) { if (m === 'GET') return await packGet(req, env, g[1], now); if (m === 'DELETE') return await packDelete(req, env, g[1], now); }
    if ((g = /^\/v1\/community\/packs\/([0-9a-f]{12})\/download$/.exec(p)) && m === 'POST') return await packDownload(req, env, g[1], now);
    if ((g = /^\/v1\/community\/packs\/([0-9a-f]{12})\/report$/.exec(p)) && m === 'POST') return await packReport(req, env, g[1], now);
    if (m === 'GET' && p === '/v1/owner/community/queue') return await ownerQueue(req, env, now);
    if ((g = /^\/v1\/owner\/community\/([0-9a-f]{12})\/(approve|reject)$/.exec(p)) && m === 'POST') return await ownerDecide(req, env, g[1], g[2] === 'approve', now);
    throw new HttpError(404, 'notfound');
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { ok: false, error: e.code });
    if (e instanceof ValidationError) return json(400, { ok: false, error: 'invalid', message: e.message });
    return json(500, { ok: false, error: 'internal' });           // подробности (и тем более секреты) наружу не отдаём
  }
}
// Раз в час (Cron Trigger): просроченные тестовые аккаунты удаляются на сервере, старые служебные записи чистятся
export async function purge(env, now = Date.now()) {
  await purgeExpired(env, now);
  await env.DB.prepare('DELETE FROM ratelimit WHERE window_start < ?1').bind(now - 86400e3).run();
  await env.DB.prepare('DELETE FROM audit WHERE at < ?1').bind(now - 90 * 86400e3).run();
}
export default { fetch: (req, env) => handle(req, env), scheduled: (ev, env, ctx) => ctx.waitUntil(purge(env)) };
