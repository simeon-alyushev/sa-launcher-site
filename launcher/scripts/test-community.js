// Vox Community (бэкенд): публикация, модерация, жалобы, лимиты, защита.   node scripts/test-community.js
const assert = require('assert'), fs = require('fs'), path = require('path');
process.removeAllListeners('warning'); process.on('warning', () => {});
const makeD1 = require('./d1shim');
const SCHEMA = fs.readFileSync(path.join(__dirname, '../../worker/schema.sql'), 'utf8');
const OWNER = '11111111-2222-4333-8444-555555555555', OWNER_N = OWNER.replace(/-/g, ''), SECRET = 'x'.repeat(40);
(async () => {
  const W = await import('../../worker/src/index.mjs'), C = await import('../../worker/src/core.mjs');
  let clock = 1_800_000_000_000;
  const users = { 'tok-owner': { id: OWNER_N, name: 'simeon1alyushev' }, 'tok-a': { id: 'a'.repeat(32), name: 'Alice' }, 'tok-b': { id: 'b'.repeat(32), name: 'Bob' }, 'tok-c': { id: 'c'.repeat(32), name: 'Carol' }, 'tok-d': { id: 'd'.repeat(32), name: 'Dave' } };
  const fetchFake = async (url, o) => { const t = /^Bearer (.+)$/.exec(o.headers.Authorization)[1]; return users[t] ? new Response(JSON.stringify(users[t]), { status: 200 }) : new Response('', { status: 401 }); };
  const env = { DB: makeD1(SCHEMA), OWNER_UUID: OWNER, SESSION_SECRET: SECRET };
  const call = async (method, p, { token, body, ip = '1.1.1.1' } = {}) => { const h = { 'cf-connecting-ip': ip }; if (token) h.authorization = 'Bearer ' + token;
    const r = await W.handle(new Request('https://sa.example' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env, { fetch: fetchFake, now: () => clock }); return { status: r.status, body: await r.json() }; };
  const tok = {}; for (const k of Object.keys(users)) tok[k] = (await call('POST', '/v1/auth/login', { body: { mcToken: k } })).body.token;
  const pack = (o = {}) => ({ title: 'Лёгкая сборка', desc: 'Для слабых ПК', mcVersion: '1.20.1', loader: 'fabric', items: [{ type: 'mod', slug: 'sodium', name: 'Sodium' }, { type: 'shader', slug: 'complementary-reimagined', name: 'Complementary' }], ...o });

  // валидация (чистая)
  assert.throws(() => C.validatePack(pack({ title: 'ab' })), /название/); assert.throws(() => C.validatePack(pack({ desc: 'качай на http://evil.tld' })), /ссылки/);
  assert.throws(() => C.validatePack(pack({ title: 'мод на evil.com' })), /ссылки/); assert.throws(() => C.validatePack(pack({ desc: 'пиши в discord.gg/abc' })), /ссылки/);
  assert.throws(() => C.validatePack(pack({ mcVersion: '1.x' })), /версия/); assert.throws(() => C.validatePack(pack({ loader: 'evil' })), /загрузчик/);
  assert.throws(() => C.validatePack(pack({ items: [] })), /состав/); assert.throws(() => C.validatePack(pack({ items: [{ type: 'exe', slug: 'abc', name: 'x' }] })), /тип/);
  assert.throws(() => C.validatePack(pack({ items: [{ type: 'mod', slug: '../etc', name: 'x' }] })), /slug/); assert.throws(() => C.validatePack(pack({ loader: 'vanilla' })), /vanilla/);
  assert.throws(() => C.validatePack(pack({ items: Array.from({ length: 61 }, (_, i) => ({ type: 'mod', slug: 'mod' + i + 'x', name: 'm' })) })), /состав/);
  assert.strictEqual(C.validatePack(pack({ items: [{ type: 'mod', slug: 'Sodium', name: 'S' }, { type: 'mod', slug: 'sodium', name: 'S' }] })).items.length, 1, 'дубликаты схлопываются');

  // публикация требует входа; новая сборка не видна в каталоге
  assert.strictEqual((await call('POST', '/v1/community/packs', { body: pack() })).status, 401);
  let r = await call('POST', '/v1/community/packs', { token: tok['tok-a'], body: pack() }); assert(r.status === 200 && r.body.status === 'pending'); const id = r.body.id;
  assert.strictEqual((await call('GET', '/v1/community/packs')).body.packs.length, 0, 'до одобрения не видна');
  assert.strictEqual((await call('GET', '/v1/community/packs/' + id)).status, 404, 'чужие непроверенные недоступны'); assert.strictEqual((await call('GET', '/v1/community/packs/' + id, { token: tok['tok-b'] })).status, 404);
  assert.strictEqual((await call('GET', '/v1/community/packs/' + id, { token: tok['tok-a'] })).status, 200, 'автор видит свою'); assert.strictEqual((await call('GET', '/v1/community/mine', { token: tok['tok-a'] })).body.packs[0].status, 'pending');
  assert.strictEqual((await call('POST', '/v1/community/packs', { token: tok['tok-a'], body: pack({ desc: 'http://x.y' }) })).status, 400);

  // модерация — только владелец
  assert.strictEqual((await call('GET', '/v1/owner/community/queue', { token: tok['tok-a'] })).status, 403); assert.strictEqual((await call('POST', `/v1/owner/community/${id}/approve`, { token: tok['tok-a'] })).status, 403);
  r = await call('GET', '/v1/owner/community/queue', { token: tok['tok-owner'] }); assert(r.body.packs.length === 1 && r.body.packs[0].items.length === 2);
  assert.strictEqual((await call('POST', `/v1/owner/community/${id}/approve`, { token: tok['tok-owner'] })).body.status, 'approved');
  assert.strictEqual((await call('POST', `/v1/owner/community/${id}/approve`, { token: tok['tok-owner'] })).status, 404, 'повторное решение невозможно');
  r = await call('GET', '/v1/community/packs'); assert(r.body.packs.length === 1 && r.body.packs[0].author === 'Alice' && r.body.packs[0].itemCount === 2 && !r.body.packs[0].items, 'список без состава');
  assert.strictEqual((await call('GET', '/v1/community/packs/' + id)).body.pack.items[1].type, 'shader');
  assert.strictEqual((await call('GET', '/v1/community/packs?q=лёг')).body.packs.length, 1); assert.strictEqual((await call('GET', '/v1/community/packs?q=xyz')).body.packs.length, 0);
  assert.strictEqual((await call('GET', '/v1/community/packs?loader=forge')).body.packs.length, 0); assert.strictEqual((await call('GET', '/v1/community/packs?q=л%25к')).body.packs.length, 0, '% не шаблон: «а» находит, но не всё подряд');

  // загрузки: один счёт с IP в сутки
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/download`)).body.counted, true); assert.strictEqual((await call('POST', `/v1/community/packs/${id}/download`)).body.counted, false);
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/download`, { ip: '2.2.2.2' })).body.counted, true); assert.strictEqual((await call('GET', '/v1/community/packs/' + id)).body.pack.downloads, 2);

  // жалобы: нельзя на свою, один раз от игрока, 3 → снова на модерацию
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/report`, { token: tok['tok-a'], body: { reason: 'spam' } })).body.error, 'own');
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/report`, { token: tok['tok-b'], body: { reason: 'bad' } })).status, 400);
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/report`, { token: tok['tok-b'], body: { reason: 'spam' } })).body.hidden, false);
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/report`, { token: tok['tok-b'], body: { reason: 'spam' } })).body.duplicate, true);
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/report`, { token: tok['tok-c'], body: { reason: 'broken' } })).body.hidden, false);
  assert.strictEqual((await call('GET', '/v1/community/packs')).body.packs.length, 1);
  assert.strictEqual((await call('POST', `/v1/community/packs/${id}/report`, { token: tok['tok-d'], body: { reason: 'inappropriate' } })).body.hidden, true);
  assert.strictEqual((await call('GET', '/v1/community/packs')).body.packs.length, 0, 'скрыта после 3 жалоб'); r = await call('GET', '/v1/owner/community/queue', { token: tok['tok-owner'] }); assert(r.body.packs[0].reports === 3);
  assert.strictEqual((await call('POST', `/v1/owner/community/${id}/reject`, { token: tok['tok-owner'], body: { reason: 'Спам' } })).body.status, 'rejected');
  r = await call('GET', '/v1/community/mine', { token: tok['tok-a'] }); assert(r.body.packs[0].status === 'rejected' && r.body.packs[0].rejectReason === 'Спам');
  const au = (await call('GET', '/v1/owner/audit?limit=20', { token: tok['tok-owner'] })).body.entries.map(e => e.action); for (const a of ['community.approve', 'community.autohide', 'community.reject']) assert(au.includes(a), a);

  // удаление: автор или владелец; чужой — нет
  r = await call('POST', '/v1/community/packs', { token: tok['tok-a'], body: pack({ title: 'Вторая сборка' }) }); const id2 = r.body.id;
  assert.strictEqual((await call('DELETE', '/v1/community/packs/' + id2, { token: tok['tok-b'] })).status, 403); assert.strictEqual((await call('DELETE', '/v1/community/packs/' + id2, { token: tok['tok-owner'] })).status, 200);
  assert.strictEqual((await call('GET', '/v1/community/packs/' + id2, { token: tok['tok-a'] })).status, 404);
  r = await call('POST', '/v1/community/packs', { token: tok['tok-a'], body: pack({ title: 'Третья сборка' }) }); assert.strictEqual((await call('DELETE', '/v1/community/packs/' + r.body.id, { token: tok['tok-a'] })).status, 200, 'автор удаляет свою');

  // лимиты: 5 ожидающих; 5 публикаций в час
  clock += 3600e3 + 1; for (const k of Object.keys(users)) tok[k] = (await call('POST', '/v1/auth/login', { body: { mcToken: k } })).body.token; for (let i = 0; i < 4; i++) assert.strictEqual((await call('POST', '/v1/community/packs', { token: tok['tok-b'], body: pack({ title: 'Сборка номер ' + i }) })).status, 200);
  assert.strictEqual((await call('POST', '/v1/community/packs', { token: tok['tok-b'], body: pack({ title: 'Сборка номер 5' }) })).status, 200);
  r = await call('POST', '/v1/community/packs', { token: tok['tok-b'], body: pack({ title: 'Сборка номер 6' }) }); assert(r.status === 409 || r.status === 429, 'лимит: ' + r.status);
  // офлайн-токен без имени публиковать не может (нет подтверждённого ника)
  const t0 = tok['tok-c']; assert.strictEqual((await call('POST', '/v1/community/packs', { token: 'x.y', body: pack() })).status, 401);
  // SQL-инъекции в поиске не ломают
  assert.strictEqual((await call('GET', "/v1/community/packs?q=' OR 1=1 --")).status, 200);

  // клиент лаунчера: маршруты Community, публичные без входа, id проверяется
  {
    const { Backend, ROUTES } = require('../src/main/core/backend'); const sent = [];
    const bk = new Backend({ cfg: { url: 'https://sa.example' }, fetchImpl: async (u, o) => { sent.push([o.method, u.replace('https://sa.example', ''), !!(o.headers || {}).Authorization]); return new Response(JSON.stringify({ ok: true, packs: [] }), { status: 200 }); } });
    await bk.call('communityList', { q: 'a b&c=1', sort: 'popular', page: 2 }); assert.deepStrictEqual(sent[0], ['GET', '/v1/community/packs?q=a%20b%26c%3D1&sort=popular&page=2', false], 'публичный вызов без входа, запрос закодирован');
    await assert.rejects(bk.call('communityPublish', { title: 'x' }), /fbSignedOut/, 'публикация без входа невозможна'); await assert.rejects(bk.call('communityGet', { id: '../x' }), /fbDenied/, 'id только из 12 hex');
    await assert.rejects(bk.call('ownerCommunityQueue'), /fbSignedOut/); assert(Object.keys(ROUTES).filter(k => /community/i.test(k)).length === 10);
  }
  console.log('community: ok');
})().catch(e => { console.error(e); process.exit(1); });
