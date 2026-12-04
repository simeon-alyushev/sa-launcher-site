// Бэкенд Voxlin (Cloudflare Worker + D1): вход, права владельца, конфигурация (переименование сборок), Discord, тестовые аккаунты на 4 часа, защита.   node scripts/test-worker.js
// База — настоящий SQLite (как в D1), Mojang и Discord — подставные.
const assert = require('assert'), fs = require('fs'), path = require('path');
process.removeAllListeners('warning'); process.on('warning', () => {});
const makeD1 = require('./d1shim');
const SCHEMA = fs.readFileSync(path.join(__dirname, '../../worker/schema.sql'), 'utf8');
const OWNER = '11111111-2222-4333-8444-555555555555', OWNER_N = OWNER.replace(/-/g, ''), OTHER = 'aaaaaaaabbbb4ccc8dddeeeeeeeeeeee', SECRET = 'x'.repeat(40);
const HOOK = 'https://discord.com/api/webhooks/123456/abcDEF-ghi_JKL';

(async () => {
  const W = await import('../../worker/src/index.mjs'), C = await import('../../worker/src/core.mjs');
  let clock = 1_800_000_000_000, hooks = [], mojangDown = false;
  const mcTokens = { 'tok-owner': { id: OWNER_N, name: 'simeon1alyushev' }, 'tok-other': { id: OTHER, name: 'Player' } };
  const fetchFake = async (url, o) => {
    if (String(url).startsWith('https://api.minecraftservices.com/')) {
      if (mojangDown) return new Response('', { status: 503 });
      const t = /^Bearer (.+)$/.exec((o.headers || {}).Authorization || '')[1];
      if (t === 'tok-nolic') return new Response('', { status: 404 });
      return mcTokens[t] ? new Response(JSON.stringify(mcTokens[t]), { status: 200 }) : new Response('', { status: 401 });
    }
    if (String(url) === HOOK) { hooks.push(JSON.parse(o.body)); return new Response(null, { status: 204 }); }
    throw new Error('неожиданный запрос ' + url);
  };
  const mkEnv = (o = {}) => ({ DB: makeD1(SCHEMA), OWNER_UUID: OWNER, SESSION_SECRET: SECRET, DISCORD_WEBHOOK: HOOK, ...o });
  let env = mkEnv();
  const call = async (method, p, { token, body, ip = '1.1.1.1', raw, e = env } = {}) => {
    const h = { 'cf-connecting-ip': ip }; if (token) h.authorization = 'Bearer ' + token;
    const r = await W.handle(new Request('https://sa.example' + p, { method, headers: h, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined }), e, { fetch: fetchFake, now: () => clock });
    return { status: r.status, headers: r.headers, body: await r.json() };
  };
  const login = async (tok, consent = false, ip) => (await call('POST', '/v1/auth/login', { body: { mcToken: tok, consent, version: '1.9.8' }, ip }));
  const tOwner = (await login('tok-owner')).body.token, tOther = (await login('tok-other')).body.token;

  // ---- вход ----
  let r = await login('tok-owner'); assert(r.status === 200 && r.body.owner === true && r.body.uid === 'mc-' + OWNER_N);
  r = await login('tok-other'); assert(r.status === 200 && r.body.owner === false, 'обычный игрок не владелец');
  assert.strictEqual((await login('bad-token')).status, 401); assert.strictEqual((await login('tok-nolic')).body.error, 'nolicense');
  mojangDown = true; assert.strictEqual((await login('tok-owner')).status, 502); mojangDown = false;
  assert.strictEqual((await call('POST', '/v1/auth/login', { body: { mcToken: 'a b c' } })).status, 401, 'мусор вместо токена');
  assert.strictEqual((await call('POST', '/v1/auth/login', { body: { uuid: OWNER_N, name: 'simeon1alyushev' } })).status, 401, 'UUID от клиента ничего не значит: нужен токен, который подтвердит Mojang');
  assert(r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('cache-control') === 'no-store');
  // согласие: без него в базе пользователя нет
  const e2 = mkEnv(); await call('POST', '/v1/auth/login', { body: { mcToken: 'tok-other', version: '1' }, e: e2 }); assert.strictEqual((await e2.DB.prepare('SELECT COUNT(*) c FROM users').first()).c, 0);
  await call('POST', '/v1/auth/login', { body: { mcToken: 'tok-other', consent: true, version: '1.9.8' }, e: e2 }); assert.deepStrictEqual({ ...(await e2.DB.prepare('SELECT name, version FROM users').first()) }, { name: 'Player', version: '1.9.8' });
  assert(!/mcToken|tok-other/.test(e2.DB.dump()), 'токены Minecraft нигде не сохраняются');

  // ---- права ----
  assert.strictEqual((await call('GET', '/v1/owner/ping')).status, 401);
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: tOther })).status, 403, 'обычный игрок — запрещено');
  assert.deepStrictEqual((await call('GET', '/v1/owner/ping', { token: tOwner })).body, { ok: true, owner: true });
  const [pl, sig] = tOwner.split('.'); const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(pl, 'base64url')), exp: 9e15 })).toString('base64url');
  const fakeOwner = (await login('tok-other')).body.token.split('.')[0]; const swapped = fakeOwner.replace(/.$/, 'A') + '.' + sig;
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: swapped })).status, 401, 'подделанный токен');
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: forged + '.' + sig })).status, 401, 'токен с чужой подписью');
  const noOwner = mkEnv({ OWNER_UUID: undefined }); const t0 = (await login('tok-owner')).body.token;
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: t0, e: noOwner })).status, 503, 'OWNER_UUID не задан → владельца нет');
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: t0, e: mkEnv({ OWNER_UUID: 'garbage' }) })).status, 503);
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: t0, e: mkEnv({ OWNER_UUID: OTHER }) })).status, 403, 'владелец сменился в настройке — старый токен больше не владелец');
  assert.strictEqual((await call('GET', '/v1/owner/ping', { token: t0, e: mkEnv({ SESSION_SECRET: 'short' }) })).status, 503, 'слабый SESSION_SECRET не принимается');
  // срок и выход
  const tOld = (await login('tok-owner')).body.token; clock += 3600e3 + 1000; assert.strictEqual((await call('GET', '/v1/owner/ping', { token: tOld })).status, 401, 'токен живёт час');
  const tA = (await login('tok-owner')).body.token; assert.strictEqual((await call('GET', '/v1/owner/ping', { token: tA })).status, 200);
  assert.strictEqual((await call('POST', '/v1/auth/logout', { token: tA })).status, 200); assert.strictEqual((await call('GET', '/v1/owner/ping', { token: tA })).status, 401, 'после выхода украденный токен не работает');
  clock += 5000; const tB = (await login('tok-owner')).body.token; assert.strictEqual((await call('GET', '/v1/owner/ping', { token: tB })).status, 200, 'новый вход после выхода работает');
  const T = tB, TO = (await login('tok-other')).body.token;

  // ---- конфигурация: переименование сборок Vox для всех ----
  assert.deepStrictEqual((await call('GET', '/v1/config')).body.builds, {}); assert.strictEqual((await call('GET', '/v1/config')).headers.get('cache-control'), 'public, max-age=60');
  r = await call('PUT', '/v1/owner/config/builds', { token: T, body: { value: { 'vanilla-sa': { name: 'Классика Vox', desc: 'Описание' } }, expectRev: 0 } }); assert(r.status === 200 && r.body.rev === 1);
  assert.deepStrictEqual((await call('GET', '/v1/config')).body.builds, { 'vanilla-sa': { name: 'Классика Vox', desc: 'Описание' } }, 'видно всем без входа');
  assert.strictEqual((await call('PUT', '/v1/owner/config/builds', { token: TO, body: { value: {} } })).status, 403, 'не владелец не может менять');
  assert.strictEqual((await call('PUT', '/v1/owner/config/builds', { token: T, body: { value: { 'hacker-sa': { name: 'x' } } } })).status, 400, 'неизвестная сборка');
  assert.strictEqual((await call('PUT', '/v1/owner/config/builds', { token: T, body: { value: { 'pvp-sa': { name: '   ' } } } })).status, 400, 'пустое имя');
  r = await call('PUT', '/v1/owner/config/builds', { token: T, body: { value: { 'pvp-sa': { name: 'PvP‮\n' + 'x'.repeat(60) } }, expectRev: 1 } }); assert(r.status === 200); assert(r.body.value['pvp-sa'].name.length === 40 && !/[‮\n]/.test(r.body.value['pvp-sa'].name), 'управляющие символы убраны, длина ограничена');
  assert.strictEqual((await call('PUT', '/v1/owner/config/builds', { token: T, body: { value: {}, expectRev: 1 } })).status, 409, 'конфликт версий: не затираем чужую правку молча');
  assert.strictEqual((await call('PUT', '/v1/owner/config/nonsense', { token: T, body: { value: {} } })).status, 404);
  // откат
  r = await call('POST', '/v1/owner/config/builds/rollback', { token: T, body: { rev: 1 } }); assert(r.status === 200 && r.body.rev === 3 && r.body.from === 1);
  assert.deepStrictEqual((await call('GET', '/v1/config')).body.builds, { 'vanilla-sa': { name: 'Классика Vox', desc: 'Описание' } });
  assert.strictEqual((await call('POST', '/v1/owner/config/builds/rollback', { token: T, body: { rev: 99 } })).status, 404);
  r = await call('GET', '/v1/owner/config', { token: T }); assert.deepStrictEqual(r.body.config.builds.history.map(h => h.rev), [3, 2, 1]); assert.strictEqual(r.body.config.builds.rev, 3);
  // ссылки
  const L = v => call('PUT', '/v1/owner/config/links', { token: T, body: { value: v } });
  assert.strictEqual((await L({ discord: 'https://discord.gg/abc123', site: 'https://example.com/' })).status, 200);
  for (const bad of [{ discord: 'http://discord.gg/x' }, { discord: 'https://evil.com/x' }, { discord: 'https://user:pw@discord.gg/x' }, { site: 'javascript:alert(1)' }, { other: 'https://a.b' }, { site: 'https://a.b/' + 'x'.repeat(250) }]) assert.strictEqual((await L(bad)).status, 400, JSON.stringify(bad));

  // ---- Discord ----
  r = await call('POST', '/v1/owner/discord/announce', { token: T, body: { text: 'Привет @everyone' } }); assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(hooks[0].allowed_mentions, { parse: [] }, 'пинги отключены'); assert.strictEqual(hooks[0].content, 'Привет @everyone');
  assert.strictEqual((await call('POST', '/v1/owner/discord/announce', { token: T, body: { text: 'x'.repeat(1001) } })).status, 400);
  assert.strictEqual((await call('POST', '/v1/owner/discord/announce', { token: TO, body: { text: 'hi' } })).status, 403);
  assert.strictEqual((await call('POST', '/v1/owner/discord/announce', { token: T, body: { text: 'hi' }, e: Object.assign(mkEnv(), { DISCORD_WEBHOOK: undefined }) })).status, 503, 'вебхук не настроен');
  const envNoHook = mkEnv({ DISCORD_WEBHOOK: 'https://evil.example/hook' }); const tN = (await login('tok-owner')).body.token; (await call('POST', '/v1/auth/login', { body: { mcToken: 'tok-owner' }, e: envNoHook }));
  const tN2 = (await call('POST', '/v1/auth/login', { body: { mcToken: 'tok-owner' }, e: envNoHook })).body.token; assert.strictEqual((await call('POST', '/v1/owner/discord/announce', { token: tN2, body: { text: 'hi' }, e: envNoHook })).status, 503, 'чужой адрес вебхука не принимается');

  // ---- тестовые аккаунты на 4 часа ----
  const mkTest = (nick, token = T) => call('POST', '/v1/owner/testaccounts', { token, body: { nick } });
  r = await mkTest('TestUser_1'); assert(r.status === 200 && /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(r.body.code)); assert.strictEqual(r.body.expiresAt, clock + 4 * 3600e3, 'ровно 4 часа, задаёт сервер');
  const code = r.body.code, plain = code.replace(/-/g, ''); assert(!env.DB.dump().includes(plain) && !env.DB.dump().includes(code), 'в базе нет самого кода, только хэш');
  assert.strictEqual((await mkTest('bad nick!')).status, 400); assert.strictEqual((await mkTest('ab')).status, 400); assert.strictEqual((await mkTest('Test2', TO)).status, 403);
  assert.strictEqual((await call('POST', '/v1/owner/testaccounts', { token: T, body: { nick: 'Test3', expiresAt: clock + 999e9 } })).body.expiresAt, clock + 4 * 3600e3, 'клиент не может продлить срок');
  const red = code => call('POST', '/v1/testaccount/redeem', { body: { code }, ip: '9.9.9.9' });
  r = await red(code); assert.deepStrictEqual([r.status, r.body.nick, r.body.expiresAt], [200, 'TestUser_1', clock + 4 * 3600e3]);
  assert.strictEqual((await red(code.toLowerCase().replace(/-/g, ' '))).status, 200, 'регистр и разделители не важны');
  const inv = await red('AAAA-BBBB-CCCC'); assert.deepStrictEqual([inv.status, inv.body], [404, { ok: false, error: 'invalid' }]);
  assert.deepStrictEqual((await red('нет')).body, inv.body);
  r = await call('GET', '/v1/owner/testaccounts', { token: T }); assert(r.body.accounts.length === 2 && r.body.accounts.every(a => !('code' in a) && !('code_hash' in a)), 'список без кодов');
  // 4 часа прошли: код не работает, запись удалена на сервере
  clock += 4 * 3600e3 - 1; assert.strictEqual((await red(code)).status, 200); clock += 1;
  const expired = await red(code); assert.deepStrictEqual([expired.status, expired.body], [404, inv.body], 'просроченный выглядит так же, как несуществующий');
  assert.strictEqual((await env.DB.prepare('SELECT COUNT(*) c FROM test_accounts').first()).c, 0, 'просроченные удалены из базы');
  // удаление владельцем, лимит активных, cron
  const tT = (await login('tok-owner')).body.token; const ids = []; for (let n = 0; n < 10; n++) { const x = await mkTest('Acc' + n, tT); assert.strictEqual(x.status, 200); ids.push(x.body.id); }
  assert.strictEqual((await mkTest('AccExtra', tT)).body.error, 'toomany', 'не больше 10 активных');
  r = await call('DELETE', '/v1/owner/testaccounts/' + ids[0], { token: tT }); assert.strictEqual(r.body.removed, 1);
  assert.strictEqual((await call('DELETE', '/v1/owner/testaccounts/zzzz', { token: tT })).status, 404);
  clock += 5 * 3600e3; await W.purge(env, clock); assert.strictEqual((await env.DB.prepare('SELECT COUNT(*) c FROM test_accounts').first()).c, 0, 'cron-очистка');
  // перебор кодов ограничен
  const e3 = mkEnv(); let last; for (let n = 0; n < 21; n++) last = await call('POST', '/v1/testaccount/redeem', { body: { code: 'AAAA-AAAA-AAAA' }, ip: '7.7.7.7', e: e3 }); assert.strictEqual(last.status, 429, 'после 20 попыток за 10 минут — 429');
  clock += 601e3; assert.strictEqual((await call('POST', '/v1/testaccount/redeem', { body: { code: 'AAAA-AAAA-AAAA' }, ip: '7.7.7.7', e: e3 })).status, 404, 'окно прошло');
  // вход тоже ограничен
  const e4 = mkEnv(); for (let n = 0; n < 20; n++) await call('POST', '/v1/auth/login', { body: { mcToken: 'bad' }, ip: '8.8.8.8', e: e4 }); assert.strictEqual((await call('POST', '/v1/auth/login', { body: { mcToken: 'tok-owner' }, ip: '8.8.8.8', e: e4 })).status, 429);

  // ---- аудит и статистика ----
  const tS = (await login('tok-owner')).body.token; r = await call('GET', '/v1/owner/audit?limit=200', { token: tS }); const acts = r.body.entries.map(x => x.action);
  for (const a of ['owner.login', 'config.set', 'config.rollback', 'discord.announce', 'testaccount.create', 'testaccount.delete']) assert(acts.includes(a), 'в журнале есть ' + a);
  assert(!JSON.stringify(r.body).includes(HOOK) && !JSON.stringify(r.body).includes(plain) && !JSON.stringify(r.body).includes(SECRET), 'в журнале нет секретов');
  assert.strictEqual((await call('GET', '/v1/owner/audit', { token: (await login('tok-other')).body.token })).status, 403);
  r = await call('GET', '/v1/owner/stats', { token: tS }); assert(r.body.users === 0 && r.body.audits > 5 && r.body.testAccounts === 0);
  assert.deepStrictEqual(C.scrub({ webhook: 'x', code: 'ABCD', note: 'ok', nested: { Authorization: 'Bearer z', api_key: 'k' } }), { webhook: '[скрыто]', code: '[скрыто]', note: 'ok', nested: { Authorization: '[скрыто]', api_key: '[скрыто]' } });

  // ---- защита входа ----
  assert.strictEqual((await call('POST', '/v1/auth/login', { raw: '{"mcToken":' })).status, 400); assert.strictEqual((await call('POST', '/v1/auth/login', { raw: '[]' })).status, 400);
  assert.strictEqual((await call('POST', '/v1/auth/login', { raw: JSON.stringify({ mcToken: 'a'.repeat(40000) }) })).status, 413);
  assert.strictEqual((await call('GET', '/v1/nothing')).status, 404); assert.strictEqual((await call('DELETE', '/v1/config')).status, 404);
  const broken = mkEnv(); const tb = (await call('POST', '/v1/auth/login', { body: { mcToken: 'tok-owner' }, e: broken, ip: '5.5.5.5' })).body.token; broken.DB.prepare = () => { throw new Error('SECRET-DB-DETAIL'); };
  r = await call('GET', '/v1/owner/ping', { token: tb, e: broken }); assert.deepStrictEqual([r.status, r.body], [500, { ok: false, error: 'internal' }], 'внутренние ошибки наружу не раскрываются');
  // токены: утилиты
  assert.strictEqual(await C.verifyToken(SECRET, 'a.b.c', clock), null); assert.strictEqual(await C.verifyToken(SECRET, '', clock), null); assert.strictEqual(await C.verifyToken('y'.repeat(40), tS, clock), null, 'подпись другим секретом');
  console.log('worker: ok');
})().catch(e => { console.error(e); process.exit(1); });
