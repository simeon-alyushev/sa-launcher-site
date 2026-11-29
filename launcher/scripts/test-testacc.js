// Тестовые офлайн-аккаунты на 4 часа: UUID, срок, автоудаление, обычные аккаунты не затрагиваются.   node scripts/test-testacc.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const TA = require('../src/main/core/testacc'), { Store } = require('../src/main/core/store'), auth = require('../src/main/core/auth');
(async () => {
  // UUID офлайн-игрока совпадает с тем, что считает сам Minecraft (известное значение для Notch)
  assert.strictEqual(TA.offlineUuid('Notch'), 'b50ad385-829d-3141-a216-7e7d7539ba7f');
  assert.notStrictEqual(TA.offlineUuid('notch'), TA.offlineUuid('Notch'), 'регистр ника важен');
  const now = 1_800_000_000_000, H = 3600e3;
  const a = TA.make({ nick: 'Tester_1', expiresAt: now + 4 * H }, now); assert.deepStrictEqual([a.p, a.name, a.testUntil, a.accessToken], ['test', 'Tester_1', now + 4 * H, '0']);
  assert.strictEqual(TA.make({ nick: 'Tester_1', expiresAt: now + 99 * H }, now).testUntil, now + TA.MAX_MS, 'даже подделанный ответ сервера не даст больше 4 часов');
  for (const bad of [{ nick: 'a b', expiresAt: now + H }, { nick: 'ab', expiresAt: now + H }, { nick: 'x'.repeat(17), expiresAt: now + H }, { nick: 'ok_nick', expiresAt: now - 1 }, { nick: 'ok_nick', expiresAt: 'x' }, { nick: 'ok_nick' }, { nick: '<b>', expiresAt: now + H }]) assert.throws(() => TA.make(bad, now), /testInvalid/, JSON.stringify(bad));
  // хранилище: тестовый живёт, просроченный и обычные аккаунты ведут себя по правилам
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-')); let s = new Store(dir);
  const real = Date.now();
  s.saveAccount({ p: 'ms', id: 'ms1', name: 'Real', accessToken: 'x', refreshToken: 'y' });
  s.saveAccount(TA.make({ nick: 'Live_1', expiresAt: real + 4 * H }, real)); s.saveAccount({ ...TA.make({ nick: 'Dead_1', expiresAt: real + 10 }, real), testUntil: real - 5, expiresAt: real - 5 });
  s.saveAccount({ p: 'ely', id: 'ely1', name: 'E', accessToken: 'x' });
  assert(s.accounts().find(x => x.name === 'Live_1').testUntil > real, 'срок виден в списке аккаунтов');
  s = new Store(dir); s.purgeUnlicensed(); assert.deepStrictEqual(s.accounts().map(x => x.name).sort(), ['E', 'Live_1', 'Real'], 'при запуске просроченный тестовый удалён, живой, Microsoft и Ely.by остались');
  s.saveAccount({ p: 'test', id: 'x', name: 'Old_1', accessToken: '0', testUntil: real - 1 });
  s.set({ selected: 'x' }); assert.deepStrictEqual(TA.purge(s, real), ['x']); assert.notStrictEqual(s.settings.selected, 'x', 'выбранный удалённый аккаунт больше не выбран'); assert.strictEqual(s.accounts().length, 3);
  assert.deepStrictEqual(TA.purge(s, real), [], 'нечего удалять');
  assert.deepStrictEqual(TA.purge(s, real + 4 * H + 1000).length, 1, 'через 4 часа живой тоже удаляется'); assert.strictEqual(s.accounts().length, 2);
  assert(s.accounts().every(x => x.p !== 'test'), 'обычные аккаунты не тронуты');
  // сквозной срок: ensureFresh
  const acc = TA.make({ nick: 'Live_2', expiresAt: real + H }, real); s.saveAccount(acc);
  const fresh = await auth.ensureFresh({}, s, s.account(acc.id)); assert.strictEqual(fresh.name, 'Live_2');
  const exp = { ...acc, id: 'dead', testUntil: real - 1 }; s.saveAccount(exp); await assert.rejects(auth.ensureFresh({}, s, s.account('dead')), /testexpired/); assert(!s.account('dead'), 'просроченный удалён при попытке запуска');
  // запуск: лицензия для test не требуется, для остальных — как раньше
  const src = fs.readFileSync(path.join(__dirname, '../src/main/core/instances.js'), 'utf8'); assert(/acc\.p !== 'ely' && acc\.p !== 'test'/.test(src));
  const ms = fs.readFileSync(path.join(__dirname, '../src/main/core/mc.js'), 'utf8'); assert(/auth_uuid: account\.id/.test(ms));
  // main.js: таймер и обработчик
  const mj = fs.readFileSync(path.join(__dirname, '../src/main/main.js'), 'utf8'); assert(/scheduleTestPurge/.test(mj) && /'test:redeem'/.test(mj));
  console.log('test accounts: ok');
})().catch(e => { console.error(e); process.exit(1); });
