// Чистая логика бэкенда Voxlin (без доступа к базе и сети) — проверяется тестами: node launcher/scripts/test-worker.js
//
// Модель доверия:
//   • Личность игрока подтверждает MOJANG: Worker сам вызывает api.minecraftservices.com/minecraft/profile с Minecraft-токеном игрока.
//     UUID берётся только из ответа Mojang, а не от клиента. Ely.by и офлайн-аккаунты такого токена не имеют → владельцем стать не могут.
//   • Владелец = UUID совпал с секретом OWNER_UUID. Не задан или записан неверно — владельца нет вообще (fail closed). Каждый запрос владельца
//     заново сверяет UUID с секретом; флаг owner из токена только подсказка для интерфейса.
//   • Сессия — подписанный (HMAC-SHA256) токен на 1 час. Выход из аккаунта «отзывает» все выданные ранее токены (revoked.valid_after).

export const normUuid = s => String(s == null ? '' : s).replace(/-/g, '').toLowerCase();
export const isUuid = s => /^[0-9a-f]{32}$/.test(normUuid(s));
export const ownerUuidFrom = v => { const n = normUuid(String(v || '').trim()); return /^[0-9a-f]{32}$/.test(n) ? n : ''; };

// ---- Mojang ----
const MC_PROFILE = 'https://api.minecraftservices.com/minecraft/profile';
export class AuthError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }
export async function verifyMinecraft(token, fetchImpl, timeoutMs = 8000) {
  const t = String(token || '');
  if (!t || t.length > 4096 || !/^[A-Za-z0-9._\-]+$/.test(t)) throw new AuthError('badtoken');
  let r;
  try { r = await fetchImpl(MC_PROFILE, { headers: { Authorization: 'Bearer ' + t, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (_) { throw new AuthError('upstream'); }
  if (r.status === 401 || r.status === 403) throw new AuthError('badtoken');
  if (r.status === 404) throw new AuthError('nolicense');
  if (!r.ok) throw new AuthError('upstream');
  let j; try { j = await r.json(); } catch (_) { throw new AuthError('upstream'); }
  if (!j || !isUuid(j.id) || !/^[A-Za-z0-9_]{1,16}$/.test(String(j.name || ''))) throw new AuthError('upstream');
  return { uuid: normUuid(j.id), name: String(j.name) };
}

// ---- сессионные токены ----
const enc = new TextEncoder(), dec = new TextDecoder();
const b64u = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'), bin = atob(t + '='.repeat((4 - t.length % 4) % 4)); return Uint8Array.from(bin, c => c.charCodeAt(0)); };
const hmacKey = (secret, usage) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, usage);
export const SESSION_MS = 3600e3;
export async function signToken(secret, { uuid, owner, name }, now) {
  const p = b64u(enc.encode(JSON.stringify({ v: 1, sub: normUuid(uuid), n: /^[A-Za-z0-9_]{1,16}$/.test(String(name || '')) ? String(name) : '', owner: !!owner, iat: Math.floor(now / 1000), exp: Math.floor((now + SESSION_MS) / 1000) })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret, ['sign']), enc.encode(p));
  return p + '.' + b64u(sig);
}
// -> payload или null (подпись не сошлась, истёк, формат неверный)
export async function verifyToken(secret, token, now) {
  const [p, s, extra] = String(token || '').split('.'); if (!p || !s || extra !== undefined || p.length > 600) return null;
  let ok = false; try { ok = await crypto.subtle.verify('HMAC', await hmacKey(secret, ['verify']), unb64u(s), enc.encode(p)); } catch (_) { return null; }
  if (!ok) return null;
  let j; try { j = JSON.parse(dec.decode(unb64u(p))); } catch (_) { return null; }
  if (!j || j.v !== 1 || !isUuid(j.sub) || !Number.isFinite(j.iat) || !Number.isFinite(j.exp) || j.exp * 1000 <= now) return null;
  return j;
}

// ---- аудит: никаких секретов ----
const SECRET_KEY = /token|secret|webhook|password|authorization|api[-_]?key|code/i;
export function scrub(v, depth = 0) {
  if (depth > 4 || v == null) return v == null ? null : '…';
  if (typeof v === 'string') return v.length > 300 ? v.slice(0, 300) + '…' : v;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.slice(0, 20).map(x => scrub(x, depth + 1));
  if (typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v).slice(0, 30)) o[k] = SECRET_KEY.test(k) ? '[скрыто]' : scrub(x, depth + 1); return o; }
  return String(v);
}
export const auditEntry = ({ actor, action, target, details, now }) => ({ actor: normUuid(actor), action: String(action).slice(0, 60), target: target == null ? '' : String(target).slice(0, 120), details: scrub(details || {}), at: now });

// ---- проверка конфигурации, которую правит владелец и читают все лаунчеры ----
export const VOX_BUILDS = ['vanilla-sa', 'pvp-sa', 'servers-sa', 'explorer-sa', 'lite-sa', 'cinematic-sa'];
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, max);   // без управляющих и «скрытых» символов
export class ValidationError extends Error { constructor(msg) { super(msg); this.code = 'invalid'; } }
// builds: { "<id сборки Vox>": { name?: 1..40 символов, desc?: ≤200 } } — только известные сборки Vox
export function validateBuilds(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ValidationError('builds: ожидается объект');
  const out = {};
  for (const [id, o] of Object.entries(v)) {
    if (!VOX_BUILDS.includes(id)) throw new ValidationError('builds: неизвестная сборка ' + clean(id, 40));
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new ValidationError('builds: неверная запись ' + id);
    const e = {};
    if (o.name !== undefined) { const n = clean(o.name, 40); if (n.length < 1) throw new ValidationError('builds: пустое имя у ' + id); e.name = n; }
    if (o.desc !== undefined) { e.desc = clean(o.desc, 200); }
    out[id] = e;
  }
  return out;
}
// links: { discord?: https-ссылка на discord.gg / discord.com, site?: https-ссылка }
export function validateLinks(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ValidationError('links: ожидается объект');
  const out = {};
  for (const k of Object.keys(v)) {
    if (k !== 'discord' && k !== 'site') throw new ValidationError('links: неизвестное поле ' + clean(k, 20));
    const s = String(v[k] || '').trim(); if (!s) continue;
    let u; try { u = new URL(s); } catch (_) { throw new ValidationError('links: неверный адрес ' + k); }
    if (u.protocol !== 'https:' || u.username || u.password || s.length > 200) throw new ValidationError('links: нужна https-ссылка без логина (' + k + ')');
    if (k === 'discord' && !/^(discord\.gg|discord\.com|www\.discord\.com)$/.test(u.hostname)) throw new ValidationError('links: Discord-ссылка должна вести на discord.gg или discord.com');
    out[k] = u.href;
  }
  return out;
}
export const CONFIG_SCHEMAS = { builds: validateBuilds, links: validateLinks };

// ---- тестовые аккаунты: код выдаётся владельцем один раз, в базе хранится только его хэш ----
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';            // без похожих символов (0/O, 1/I)
export function genCode() { const b = crypto.getRandomValues(new Uint8Array(12)); let s = ''; for (const x of b) s += ALPHABET[x % 32]; return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12); }
export const normCode = s => String(s || '').toUpperCase().replace(/[\s-]/g, '');
export const validCode = s => /^[A-HJ-NP-Z2-9]{12}$/.test(normCode(s));
export async function sha256hex(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map(x => x.toString(16).padStart(2, '0')).join(''); }
export const validNick = s => /^[A-Za-z0-9_]{3,16}$/.test(String(s || ''));
export const TEST_TTL_MS = 4 * 3600e3, TEST_MAX_ACTIVE = 10;


// ---- Vox Community: сборки игроков. Хранится только СПИСОК ссылок на Modrinth {type, slug, name}: ни файлов, ни внешних адресов ----
export const PACK_TYPES = ['mod', 'resourcepack', 'shader'], PACK_LOADERS = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'], REPORT_REASONS = ['spam', 'inappropriate', 'broken', 'other'];
export const PACK_MAX_ITEMS = 60, PACK_MAX_PENDING = 5, PACK_MAX_TOTAL = 20, REPORTS_TO_HIDE = 3;
const LINKISH = /(https?:|ftp:|www\.|discord\.gg|\b[a-z0-9-]+\.(com|net|org|ru|io|gg|me|ly|to|xyz|su|ua|pl|de|tk|cc)\b)/i;
const text = (v, min, max, what, links = true) => {
  const s = clean(v, max + 1).replace(/\s+/g, ' ');
  if (s.length < min || s.length > max) throw new ValidationError(what + ': длина ' + min + '…' + max);
  if (links && LINKISH.test(s)) throw new ValidationError(what + ': ссылки в тексте запрещены');
  return s;
};
export function validatePack(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ValidationError('сборка: ожидается объект');
  const title = text(b.title, 3, 48, 'название'), descr = b.desc == null || b.desc === '' ? '' : text(b.desc, 0, 300, 'описание');
  const ver = String(b.mcVersion || ''); if (!/^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(ver)) throw new ValidationError('версия Minecraft указана неверно');
  if (!PACK_LOADERS.includes(b.loader)) throw new ValidationError('загрузчик: ' + PACK_LOADERS.join(' | '));
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > PACK_MAX_ITEMS) throw new ValidationError('состав: 1…' + PACK_MAX_ITEMS + ' элементов');
  const seen = new Set(), items = [];
  for (const it of b.items) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw new ValidationError('состав: неверный элемент');
    if (!PACK_TYPES.includes(it.type)) throw new ValidationError('состав: тип mod | resourcepack | shader');
    const slug = String(it.slug || '').toLowerCase(); if (!/^[a-z0-9][a-z0-9_\-]{1,63}$/.test(slug)) throw new ValidationError('состав: неверный slug Modrinth');
    const key = it.type + ':' + slug; if (seen.has(key)) continue; seen.add(key);
    items.push({ type: it.type, slug, name: text(it.name, 1, 60, 'имя элемента', false) });
  }
  if (b.loader === 'vanilla' && items.some(i => i.type === 'mod')) throw new ValidationError('vanilla не может содержать моды');
  return { title, desc: descr, mcVersion: ver, loader: b.loader, items };
}
export const validReason = r => REPORT_REASONS.includes(r);
export const validPackId = s => /^[0-9a-f]{12}$/.test(String(s || ''));
