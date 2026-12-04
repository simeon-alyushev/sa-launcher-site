'use strict';
// Клиент бэкенда Voxlin (Cloudflare Worker, см. /worker). Бэкенд опционален: пока в package.json → "backend": {"url"} пусто,
// status().configured === false и серверные функции недоступны (ничего не имитируется).
// • Вход только для Microsoft: Minecraft-токен уходит на ВАШ Worker, UUID подтверждает Mojang. Ely.by и офлайн на сервер не отправляются.
// • Сессия хранится ТОЛЬКО в памяти. Флаг owner — подсказка интерфейсу; права проверяет сервер при каждом вызове.
// • Публичная конфигурация (имена сборок, ссылки) читается без входа и кэшируется на диск, чтобы работать офлайн.
const U = require('./util');
const E = (k, ...a) => new Error('err:' + [k, ...a].join('|'));
const okCfg = c => { try { const u = new URL(c && c.url); return u.protocol === 'https:' && !u.username && !u.password && /\./.test(u.hostname); } catch (_) { return false; } };

// Маршруты, которые лаунчер вообще разрешает вызывать (имя → [метод, путь, тело/запрос из data])
const ROUTES = {
  ownerPing: () => ['GET', '/v1/owner/ping'],
  ownerStats: () => ['GET', '/v1/owner/stats'],
  ownerAudit: d => ['GET', '/v1/owner/audit?limit=' + Math.min(200, Math.max(1, Number(d && d.limit) || 50))],
  ownerConfig: () => ['GET', '/v1/owner/config'],
  ownerConfigSet: d => ['PUT', '/v1/owner/config/' + key(d), { value: d.value, expectRev: d.expectRev }],
  ownerConfigRollback: d => ['POST', '/v1/owner/config/' + key(d) + '/rollback', { rev: d.rev }],
  ownerAnnounce: d => ['POST', '/v1/owner/discord/announce', { text: d.text }],
  ownerTestList: () => ['GET', '/v1/owner/testaccounts'],
  ownerTestCreate: d => ['POST', '/v1/owner/testaccounts', { nick: d.nick }],
  ownerTestDelete: d => ['DELETE', '/v1/owner/testaccounts/' + id8(d)],
  // Vox Community. Публичные (без входа) помечены в PUBLIC
  communityList: d => ['GET', '/v1/community/packs?' + qs({ q: d.q, sort: d.sort === 'popular' ? 'popular' : '', version: d.version, loader: d.loader, page: Math.max(0, Math.min(500, Number(d.page) || 0)) })],
  communityGet: d => ['GET', '/v1/community/packs/' + pid(d)],
  communityDownload: d => ['POST', '/v1/community/packs/' + pid(d) + '/download', {}],
  communityMine: () => ['GET', '/v1/community/mine'],
  communityPublish: d => ['POST', '/v1/community/packs', { title: d.title, desc: d.desc, mcVersion: d.mcVersion, loader: d.loader, items: d.items }],
  communityReport: d => ['POST', '/v1/community/packs/' + pid(d) + '/report', { reason: d.reason }],
  communityDelete: d => ['DELETE', '/v1/community/packs/' + pid(d)],
  ownerCommunityQueue: () => ['GET', '/v1/owner/community/queue'],
  ownerCommunityApprove: d => ['POST', '/v1/owner/community/' + pid(d) + '/approve', {}],
  ownerCommunityReject: d => ['POST', '/v1/owner/community/' + pid(d) + '/reject', { reason: d.reason }]
};
const PUBLIC = new Set(['communityList', 'communityGet', 'communityDownload']);
function qs(o) { return Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v).slice(0, 60))).join('&'); }
function pid(d) { const k = String(d && d.id || ''); if (!/^[0-9a-f]{12}$/.test(k)) throw E('fbDenied'); return k; }
function key(d) { const k = String(d && d.key || ''); if (!/^[a-z]{1,20}$/.test(k)) throw E('fbDenied'); return k; }
function id8(d) { const k = String(d && d.id || ''); if (!/^[0-9a-f]{8}$/.test(k)) throw E('fbDenied'); return k; }
const CALLABLE = new Set(Object.keys(ROUTES));

class Backend {
  constructor({ cfg, version = '', fetchImpl = (...a) => fetch(...a), now = () => Date.now(), onChange = () => {} } = {}) {
    this.cfg = okCfg(cfg) ? { url: new URL(cfg.url).origin } : null; this.version = String(version); this.f = fetchImpl; this.now = now; this.onChange = onChange;
    this.session = null; this.error = ''; this.busy = null;
  }
  get configured() { return !!this.cfg; }
  status() { const s = this.session; return { configured: this.configured, signedIn: !!s, owner: !!(s && s.owner), uid: s ? s.uid : '', error: this.error, host: this.cfg ? new URL(this.cfg.url).host : '' }; }
  _emit() { try { this.onChange(this.status()); } catch (_) {} }
  _drop(error = '') { const had = !!this.session; this.session = null; this.error = error; if (had || error) this._emit(); }
  bind(accountId) { if (this.session && this.session.accountId !== accountId) this._drop(''); }

  async _req(method, path, body, token) {
    let r;
    try { r = await this.f(this.cfg.url + path, { method, headers: { 'User-Agent': U.UA, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) }); }
    catch (_) { throw E('fbNet'); }
    let j = null; try { j = await r.json(); } catch (_) {}
    return { status: r.status, ok: r.ok && !!j && j.ok !== false, data: j || {} };
  }

  async login(acc, { consent = false } = {}) {
    if (!this.configured) return this.status();
    if (!acc || acc.p !== 'ms' || !acc.accessToken) { this._drop(''); return this.status(); }
    if (this.busy) return this.busy;
    this.busy = (async () => {
      try {
        const r = await this._req('POST', '/v1/auth/login', { mcToken: acc.accessToken, consent: consent === true, version: this.version });
        if (!r.ok) { this._drop(r.status === 401 ? 'fbToken' : r.status === 429 ? 'fbRate' : r.status === 404 ? 'fbNoFunc' : 'fbDown'); return this.status(); }
        const d = r.data; if (!d.token || !d.uid) { this._drop('fbDown'); return this.status(); }
        this.session = { accountId: acc.id, uid: String(d.uid), owner: d.owner === true, token: String(d.token), at: this.now() };
        this.error = ''; this._emit(); return this.status();
      } catch (e) { this._drop(String(e.message || '').replace(/^err:/, '') || 'fbDown'); return this.status(); }
      finally { this.busy = null; }
    })();
    return this.busy;
  }
  async logout() {
    const s = this.session; this._drop('');
    if (!s || !this.configured) return this.status();
    try { await this._req('POST', '/v1/auth/logout', {}, s.token); } catch (_) {}
    return this.status();
  }
  // Вызов серверной функции владельца
  async call(name, data) {
    if (!this.configured) throw E('fbNotConfigured');
    if (!CALLABLE.has(name)) throw E('fbDenied');
    const s = this.session; if (!s && !PUBLIC.has(name)) throw E('fbSignedOut');
    if (s && this.now() - s.at > 55 * 60 * 1000) { this._drop('fbSignedOut'); throw E('fbSignedOut'); }     // токен живёт час: просроченный не отправляем
    const [method, path, body] = ROUTES[name](data || {});
    const r = await this._req(method, path, body, s ? s.token : undefined);
    if (r.ok) return r.data;
    const er = r.data.error;
    if (r.status === 401 && s) { this._drop('fbSignedOut'); throw E('fbSignedOut'); }
    if (r.status === 403) { if (this.session && this.session.owner) { this.session.owner = false; this._emit(); } throw E('fbDenied'); }
    if (er === 'toomany' || er === 'toomanypending') throw E('fbTooMany');
    if (er === 'noname') throw E('fbNoName');
    if (er === 'notfound' || er === 'notpending') throw E('fbNotFound');
    if (r.status === 409) throw E('fbConflict');
    if (r.status === 429) throw E('fbRate');
    if (r.status === 400) throw E('fbInvalid', r.data.message || '');
    if (r.status === 503 && er === 'unconfigured') throw E('fbUnconfigured');
    if (r.status === 503) throw E('fbOwnerUnset');
    if (r.status === 404) throw E('fbNoFunc');
    throw E('fbDown');
  }
  // Публичные вызовы (без входа)
  async publicConfig() {
    if (!this.configured) return null;
    const r = await this._req('GET', '/v1/config'); if (!r.ok) return null;
    return { builds: r.data.builds && typeof r.data.builds === 'object' ? r.data.builds : {}, links: r.data.links && typeof r.data.links === 'object' ? r.data.links : {}, rev: r.data.rev || 0 };
  }
  async redeem(code) {
    if (!this.configured) throw E('fbNotConfigured');
    const r = await this._req('POST', '/v1/testaccount/redeem', { code: String(code || '') });
    if (r.ok) return { nick: String(r.data.nick), expiresAt: Number(r.data.expiresAt) };
    if (r.status === 429) throw E('fbRate'); if (r.status === 404 || r.status === 400) throw E('testInvalid'); throw E('fbDown');
  }
}
module.exports = { Backend, okCfg, CALLABLE, ROUTES };
