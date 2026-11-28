// Старые версии Minecraft: выбор Java, проверка своей Java, старые ассеты, запуск по старому формату version.json.   node scripts/test-oldversions.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const mc = require('../src/main/core/mc'), B = require('../src/main/core/boost');

// ---- какая Java нужна ----
const noJV = (id, type = 'release', extra = {}) => ({ id, type, mainClass: 'net.minecraft.client.main.Main', ...extra });
assert.deepStrictEqual([mc.neededJava(noJV('1.7.10'), '1.7.10'), mc.javaComponent(noJV('1.7.10'), '1.7.10')], [8, 'jre-legacy']);   // раньше здесь выбиралась gamma (Java 17/21) и игра не стартовала
assert.deepStrictEqual([mc.neededJava(noJV('1.12.2'), '1.12.2'), mc.javaComponent(noJV('1.12.2'), '1.12.2')], [8, 'jre-legacy']);
assert.strictEqual(mc.neededJava(noJV('b1.7.3', 'old_beta'), 'b1.7.3'), 8); assert.strictEqual(mc.neededJava(noJV('a1.2.6', 'old_alpha'), 'a1.2.6'), 8); assert.strictEqual(mc.neededJava(noJV('c0.30_01c', 'old_alpha'), 'c0.30_01c'), 8);
assert.strictEqual(mc.javaComponent(noJV('1.17.1'), '1.17.1'), 'java-runtime-alpha'); assert.strictEqual(mc.javaComponent(noJV('1.20.1'), '1.20.1'), 'java-runtime-gamma'); assert.strictEqual(mc.javaComponent(noJV('1.21.4'), '1.21.4'), 'java-runtime-delta');
assert.strictEqual(mc.javaComponent({ ...noJV('1.16.5'), javaVersion: { component: 'jre-legacy', majorVersion: 8 } }, '1.16.5'), 'jre-legacy');   // то, что указал Mojang, имеет приоритет
assert.strictEqual(mc.neededJava(noJV('fabric-loader-0.16.0-1.8.9'), '1.8.9'), 8, 'у модифицированной версии берём версию игры сборки');
assert.strictEqual(B.guessJava('b1.7.3'), 8); assert.strictEqual(B.guessJava('1.7.10'), 8); assert.strictEqual(B.guessJava('1.20.4'), 17);

// ---- версия Java из вывода `java -version` ----
assert.strictEqual(mc.parseJavaVersion('java version "1.8.0_392"\nJava(TM) SE'), 8); assert.strictEqual(mc.parseJavaVersion('openjdk version "17.0.9" 2023-10-17'), 17);
assert.strictEqual(mc.parseJavaVersion('openjdk version "21" 2023-09-19'), 21); assert.strictEqual(mc.parseJavaVersion('openjdk 21.0.1 2023-10-17'), 21); assert.strictEqual(mc.parseJavaVersion('mess'), null);

// ---- своя Java: подходит ли к версии ----
const P = n => () => n, J = (v, id, major, extra) => mc.judgeCustomJava('/j', noJV(id, 'release', extra), id, P(major));
assert.deepStrictEqual(J(0, '1.12.2', 21), { ok: false, reason: 'new', need: 8, have: 21 });        // LaunchWrapper-эпоха на Java 21 не стартует
assert.strictEqual(J(0, '1.7.10', 17).ok, false); assert.strictEqual(J(0, '1.12.2', 8).ok, true); assert.strictEqual(J(0, '1.16.5', 17).ok, true);   // 1.13–1.16 на новой Java работают
assert.strictEqual(J(0, '1.12.2', 21, { mainClass: 'net.minecraft.launchwrapper.Launch' }).ok, false);
assert.deepStrictEqual(J(0, '1.20.1', 8), { ok: false, reason: 'old', need: 17, have: 8 });         // слишком старая Java — UnsupportedClassVersionError
assert.strictEqual(J(0, '1.20.1', 17).ok, true); assert.strictEqual(J(0, '1.21.4', 17).ok, false); assert.strictEqual(J(0, '1.21.4', 21).ok, true);
assert.strictEqual(mc.judgeCustomJava('/j', noJV('b1.7.3', 'old_beta'), 'b1.7.3', P(17)).ok, false);
assert.strictEqual(mc.judgeCustomJava('/j', noJV('1.12.2'), '1.12.2', P(null)).ok, true, 'версию узнать не удалось — доверяем как раньше');

// ---- старые ассеты ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'old-')), shared = path.join(tmp, 'shared'), put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
put(path.join(shared, 'assets/objects/ab/abcd1234'), 'SOUND'); put(path.join(shared, 'assets/objects/cd/cdef5678'), 'EVIL');
const idx = { virtual: true, objects: { 'sound/mob/cow.ogg': { hash: 'abcd1234', size: 5 }, '../../evil.txt': { hash: 'cdef5678', size: 4 }, '/abs/x': { hash: 'cdef5678', size: 4 } } };
mc.legacyAssets(shared, idx);
assert.strictEqual(fs.readFileSync(path.join(shared, 'assets/virtual/legacy/sound/mob/cow.ogg'), 'utf8'), 'SOUND');
assert(!fs.existsSync(path.join(shared, 'assets/virtual/evil.txt')) && !fs.existsSync(path.join(tmp, 'evil.txt')) && !fs.existsSync('/abs/x'), 'имя из индекса не может выйти из папки');
const gd = path.join(tmp, 'game'); mc.legacyAssets(shared, { map_to_resources: true, objects: idx.objects }, gd); assert(fs.existsSync(path.join(gd, 'resources/sound/mob/cow.ogg')));
mc.legacyAssets(shared, { objects: idx.objects }, gd);      // обычный индекс — ничего не делаем

// ---- запуск по-старому: version.json без javaVersion и arguments, виртуальные ассеты ----
(async () => {
  const sh = path.join(tmp, 'sh2'), vid = '1.7.10', inst = path.join(tmp, 'inst'), rec = path.join(tmp, 'args.txt');
  const jarBuf = 'JAR'; put(path.join(sh, 'versions', vid, vid + '.jar'), jarBuf);
  put(path.join(sh, 'versions', vid, vid + '.json'), JSON.stringify({ id: vid, type: 'release', mainClass: 'net.minecraft.client.main.Main', minecraftArguments: '--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token}', assets: 'legacy', assetIndex: { id: 'legacy', url: 'http://x/legacy.json' }, downloads: { client: { url: 'http://x/c.jar', size: jarBuf.length } }, libraries: [] }));
  put(path.join(sh, 'assets/indexes/legacy.json'), JSON.stringify({ virtual: true, objects: { 'sound/a.ogg': { hash: 'aa11', size: 3 } } })); put(path.join(sh, 'assets/objects/aa/aa11'), 'abc');
  const fake = path.join(tmp, 'fakejava.sh'); fs.writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > ${rec}\n`); fs.chmodSync(fake, 0o755);
  const run = (instExtra, log) => new Promise((res, rej) => { mc.launch({ shared: sh, instDir: inst, versionId: vid, inst: { mc: vid, name: 'T', loader: 'vanilla', ...instExtra }, account: { p: 'ms', name: 'Steve', id: 'u', accessToken: 'tok' }, settings: { javaPath: fake }, progress() {}, log, onExit: c => res(c) }).catch(rej); });
  // 1) со своей Java, подходящей по версии (probe → Java 8 через javaForce не нужен: пробуем подменить кэш)
  const real = fs.realpathSync(fake); fs.writeFileSync(fake, `#!/bin/sh\nif [ "$1" = "-version" ]; then echo 'java version "1.8.0_392"' >&2; exit 0; fi\nprintf '%s\\n' "$@" > ${rec}\n`);
  const logs = []; const code = await run({}, l => logs.push(l)); assert.strictEqual(code, 0);
  const args = fs.readFileSync(rec, 'utf8').split('\n');
  assert(args.includes('net.minecraft.client.main.Main') && args.includes('-Dlog4j2.formatMsgNoLookups=true'), 'старый формат: главный класс и защита от Log4Shell');
  assert(args.some(a => a.startsWith('-Djava.library.path=')) && args.includes('-cp'));
  assert.strictEqual(args[args.indexOf('--username') + 1], 'Steve'); assert.strictEqual(args[args.indexOf('--assetIndex') + 1], 'legacy');
  assert.strictEqual(fs.readFileSync(path.join(sh, 'assets/virtual/legacy/sound/a.ogg'), 'utf8'), 'abc', 'виртуальные ассеты разложены');
  // 2) своя Java 21 для 1.7.10 → лаунчер отказывается от неё (дальше он бы скачал Java от Mojang; сеть в тесте не нужна — прерываем на сообщении)
  fs.writeFileSync(fake, `#!/bin/sh\nif [ "$1" = "-version" ]; then echo 'openjdk version "21.0.1" 2023-10-17' >&2; exit 0; fi\nexit 0\n`);
  const fake21 = path.join(tmp, 'fake21.sh'); fs.copyFileSync(fake, fake21); fs.chmodSync(fake21, 0o755);
  let msg = ''; await assert.rejects(new Promise((res, rej) => { mc.launch({ shared: sh, instDir: inst, versionId: vid, inst: { mc: vid, name: 'T', loader: 'vanilla' }, account: { p: 'ms', name: 'S', id: 'u', accessToken: 't' }, settings: { javaPath: fake21 }, progress() {}, log: l => { if (/Своя Java/.test(l)) { msg = l; throw new Error('STOP'); } }, onExit: res }).catch(rej); }), /STOP/);
  assert(/версия 21/.test(msg) && /нужна Java 8/.test(msg));
  // 3) «Всегда использовать мою Java» (javaForce) — уважается, как и раньше
  fs.rmSync(rec, { force: true }); const l3 = []; const c3 = await new Promise((res, rej) => mc.launch({ shared: sh, instDir: inst, versionId: vid, inst: { mc: vid, name: 'T', loader: 'vanilla', javaForce: true }, account: { p: 'ms', name: 'S', id: 'u', accessToken: 't' }, settings: { javaPath: fake21 }, progress() {}, log: l => l3.push(l), onExit: res }).catch(rej)); assert.strictEqual(c3, 0); assert(!l3.some(l => /Своя Java/.test(l)));
  console.log('oldversions: ok');
})().catch(e => { console.error(e); process.exit(1); });
