// Клиент лаунчера (core/backend.js) против НАСТОЯЩЕГО кода Worker: вход, права, вызовы владельца, конфигурация, коды тестовых аккаунтов.   node scripts/test-backend.js
const assert = require('assert'), fs = require('fs'), path = require('path');
process.removeAllListeners('warning'); process.on('warning', () => {});
const makeD1 = require('./d1shim'), { Backend, okCfg, CALLABLE } = require('../src/main/core/backend');
const SCHEMA = fs.readFileSync(path.join(__dirname, '../../worker/schema.sql'), 'utf8');
const OWNER = '11111111-2222-4333-8444-555555555555', ON = OWNER.replace(/-/g, ''), OTHER = 'aaaaaaaabbbb4ccc8dddeeeeeeeeeeee';
(async () => {
  const W = await import('../../worker/src/index.mjs'); let clock = 1_800_000_000_000;
  const env = { DB: makeD1(SCHEMA), OWNER_UUID: OWNER, SESSION_SECRET: 's'.repeat(40) }, seen = [];
  const prof = { 'tok-o': { id: ON, name: 'simeon1alyushev' }, 'tok-x': { id: OTHER, name: 'simeon1alyushev' } };
  const net = async (url, o) => {            // «интернет»: Mojang — подставной, Worker — настоящий
    const u = new URL(url);
    if (u.host === 'api.minecraftservices.com') { const t = (o.headers.Authorization || '').replace('Bearer ', ''); return prof[t] ? new Response(JSON.stringify(prof[t])) : new Response('', { status: 401 }); }
    assert.strictEqual(u.host, 'sa.example.workers.dev', 'клиент ходит только на свой Worker'); seen.push(o);
    return W.handle(new Request(url, { method: o.method, headers: { 'cf-connecting-ip': '1.2.3.4', ...o.headers }, body: o.body }), env, { fetch: net, now: () => clock });
  };
  const events = []; const mk = (cfg = { url: 'https://sa.example.workers.dev' }) => new Backend({ cfg, version: '1.9.8', fetchImpl: (u, o) => (String(u).startsWith('https://sa.example') ? net(u, o) : net(u, o)), now: () => clock, onChange: s => events.push(s) });
  // настройка
  for (const bad of [null, {}, { url: '' }, { url: 'http://sa.example.workers.dev' }, { url: 'https://u:p@sa.example.dev' }, { url: 'https://localhost' }, { url: 'nonsense' }]) assert(!okCfg(bad), JSON.stringify(bad));
  const off = new Backend({ cfg: {} }); assert(!off.configured && !off.status().configured); await assert.rejects(off.call('ownerPing'), /fbNotConfigured/); assert.strictEqual(await off.publicConfig(), null); await assert.rejects(off.redeem('x'), /fbNotConfigured/);
  assert.strictEqual((await off.login({ p: 'ms', accessToken: 't' })).signedIn, false, 'без сервера вход ничего не делает');
  const b = mk(); assert(b.configured && b.status().host === 'sa.example.workers.dev');
  // Ely.by и офлайн на сервер не отправляются
  seen.length = 0; for (const a of [{ p: 'ely', accessToken: 'x', id: 'e' }, { p: 'test', accessToken: '0', id: 't' }, null]) assert.strictEqual((await b.login(a)).signedIn, false); assert.strictEqual(seen.length, 0, 'ни одного запроса');
  await assert.rejects(b.call('ownerPing'), /fbSignedOut/);
  // вход не владельца
  let st = await b.login({ p: 'ms', id: 'ms-x', accessToken: 'tok-x' }); assert(st.signedIn && !st.owner && st.uid === 'mc-' + OTHER);
  await assert.rejects(b.call('ownerPing'), /fbDenied/, 'сервер отказал: обычный игрок');
  await assert.rejects(b.call('ownerStats'), /fbDenied/); await assert.rejects(b.call('format-c'), /fbDenied/, 'неизвестные функции не вызываются');
  assert(!CALLABLE.has('__proto__'));
  // вход владельца
  const o = mk(); st = await o.login({ p: 'ms', id: 'ms-o', accessToken: 'tok-o' }, { consent: true }); assert(st.signedIn && st.owner);
  assert.deepStrictEqual({ ...(await o.call('ownerPing')) }.owner, true); assert.strictEqual((await o.call('ownerStats')).users, 1);
  // токен Minecraft не попадает ни в какие последующие запросы
  seen.length = 0; await o.call('ownerAudit'); assert(seen.every(r => !String(r.body || '').includes('tok-o') && !/tok-o/.test(JSON.stringify(r.headers))), 'токен Minecraft ушёл только при входе');
  // смена аккаунта снимает права сразу, без сети
  seen.length = 0; o.bind('ms-other'); assert(!o.status().signedIn && seen.length === 0); await assert.rejects(o.call('ownerPing'), /fbSignedOut/);
  st = await o.login({ p: 'ms', id: 'ms-o', accessToken: 'tok-o' }); assert(st.owner);
  // конфигурация: переименование сборок
  let r = await o.call('ownerConfigSet', { key: 'builds', value: { 'vanilla-sa': { name: 'Классика', desc: 'x' } }, expectRev: 0 }); assert.strictEqual(r.rev, 1);
  await assert.rejects(o.call('ownerConfigSet', { key: 'builds', value: {}, expectRev: 0 }), /fbConflict/);
  await assert.rejects(o.call('ownerConfigSet', { key: 'builds', value: { nope: { name: 'x' } } }), /fbInvalid/);
  await assert.rejects(o.call('ownerConfigSet', { key: '../x', value: {} }), /fbDenied/, 'ключ проверяется на клиенте');
  await assert.rejects(o.call('ownerTestDelete', { id: '../../owner' }), /fbDenied/);
  const pub = await mk().publicConfig(); assert.deepStrictEqual(pub.builds, { 'vanilla-sa': { name: 'Классика', desc: 'x' } }); assert.deepStrictEqual(pub.links, {});
  r = await o.call('ownerConfigRollback', { key: 'builds', rev: 1 }); assert.strictEqual(r.rev, 2);
  assert.strictEqual((await o.call('ownerConfig')).config.builds.rev, 2);
  // удалённые имена применяются к сборкам
  const B = require('../src/main/core/builds'); B.setOverrides(pub.builds); assert.strictEqual(B.info(B.BUILDS.find(x => x.id === 'vanilla-sa')).name, 'Классика'); assert.strictEqual(B.nameOf(B.BUILDS[1]), 'Vox PvP'); B.setOverrides({});
  assert.strictEqual(B.nameOf(B.BUILDS[0]), 'Vox Vanilla', 'без конфигурации — исходное имя');
  // Discord не настроен → понятная ошибка
  await assert.rejects(o.call('ownerAnnounce', { text: 'hi' }), /fbUnconfigured/);
  // тестовые аккаунты: код → клиент
  const t1 = await o.call('ownerTestCreate', { nick: 'Tester_1' }); const red = await mk().redeem(t1.code); assert.deepStrictEqual(red, { nick: 'Tester_1', expiresAt: clock + 4 * 3600e3 });
  await assert.rejects(mk().redeem('AAAA-BBBB-CCCC'), /testInvalid/);
  for (let n = 0; n < 9; n++) await o.call('ownerTestCreate', { nick: 'Acc' + n }); await assert.rejects(o.call('ownerTestCreate', { nick: 'OneMore' }), /fbTooMany/);
  // токен истёк: клиент сам не шлёт просроченное, сервер тоже откажет
  clock += 56 * 60 * 1000; await assert.rejects(o.call('ownerPing'), /fbSignedOut/); assert(!o.status().signedIn);
  // выход: права пропадают сразу, сервер отзывает токен
  clock += 1000; const o2 = mk(); await o2.login({ p: 'ms', id: 'ms-o', accessToken: 'tok-o' }); const tok = o2.session.token; await o2.logout(); assert(!o2.status().signedIn);
  const dead = await net('https://sa.example.workers.dev/v1/owner/ping', { method: 'GET', headers: { Authorization: 'Bearer ' + tok } }); assert.strictEqual(dead.status, 401, 'токен после выхода не работает');
  // сеть недоступна
  const down = new Backend({ cfg: { url: 'https://sa.example.workers.dev' }, fetchImpl: async () => { throw new Error('ENOTFOUND'); } }); st = await down.login({ p: 'ms', id: 'a', accessToken: 'tok-o' }); assert(!st.signedIn && st.error === 'fbNet'); assert.strictEqual(await down.publicConfig().catch(() => 'err'), 'err');
  assert(events.length > 0);
  console.log('backend client: ok');
})().catch(e => { console.error(e); process.exit(1); });
