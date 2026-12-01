// Движок починки: диагностика → шаги → проверка → отчёт, на подставных jar и ответах Modrinth.   node scripts/test-repair.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const U = require('../src/main/core/util'), MR = require('../src/main/core/modrinth');

// ---- минимальный zip ----
const T = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(files) {
  const parts = [], cen = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nm = Buffer.from(name), data = Buffer.from(text), h = Buffer.alloc(30), c = crc(data);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(c, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26);
    const e = Buffer.alloc(46); e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 4); e.writeUInt16LE(20, 6); e.writeUInt32LE(c, 16); e.writeUInt32LE(data.length, 20); e.writeUInt32LE(data.length, 24); e.writeUInt16LE(nm.length, 28); e.writeUInt32LE(off, 42);
    parts.push(h, nm, data); cen.push(e, nm); off += 30 + nm.length + data.length;
  }
  const cb = Buffer.concat(cen), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(cen.length / 2, 8); end.writeUInt16LE(cen.length / 2, 10); end.writeUInt32LE(cb.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cb, end]);
}

const fj = (id, mc, deps = {}, extra = {}) => zip({ 'fabric.mod.json': JSON.stringify({ id, version: extra.version || '1', depends: { minecraft: mc, ...deps }, ...(extra.json || {}) }), ...(extra.files || {}) });
const toml = lines => zip({ 'META-INF/mods.toml': lines.join('\n') });
const forgeMod = (id, ver, deps = []) => toml(['modLoader="javafml"', 'loaderVersion="[47,)"', '[[mods]]', 'modId="' + id + '"', 'version="' + ver + '"',
  ...deps.flatMap(d => ['[[dependencies.' + id + ']]', '  modId="' + d.id + '"', '  mandatory=' + (d.mandatory !== false), '  versionRange="' + (d.range || '') + '"', '  side="BOTH"'])]);

const PROJ = { 'libz-pid': { slug: 'libz', title: 'LibZ' }, 'sod-pid': { slug: 'sodium', title: 'Sodium' }, 'weak-pid': { slug: 'weakmod', title: 'Weak Mod' } };
const FILES = {}; let online = true;
const mkv = (pid, file, mcRange, vnum = '9') => { const url = 'http://x/' + file; FILES[url] = fj(PROJ[pid].slug, mcRange, {}, { version: vnum }); return { id: 'v-' + file, version_number: vnum, version_type: 'release', date_published: '2026-01-01', game_versions: ['26.1'], files: [{ primary: true, filename: file, url, hashes: { sha1: 'h-' + file }, size: FILES[url].length }], dependencies: [] }; };
const VERS = { 'libz-pid': [mkv('libz-pid', 'libz-1.jar', '26.1.x')], 'sod-pid': [mkv('sod-pid', 'sodium-26.jar', '26.1.x')], 'weak-pid': [] };
const find = x => PROJ[x] ? { id: x, ...PROJ[x] } : Object.entries(PROJ).map(([k, v]) => ({ id: k, ...v })).find(p => p.slug === x);
MR.project = async x => { const p = find(x); if (!p) throw new Error('404'); return { project_type: 'mod', icon_url: '', ...p }; };
MR.versions = async id => VERS[id] || [];
MR.version = async vid => Object.values(VERS).flat().find(v => v.id === vid);
MR.projects = async () => []; MR.lookupHashes = async () => ({}); MR.search = async () => ({ hits: [] });
U.fetchJSON = async () => { if (!online) throw new Error('offline'); return {}; };
U.download = async (url, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, FILES[url] || Buffer.from('x')); return true; };
const C = require('../src/main/core/compat'), Crash = require('../src/main/core/crash');
const { Instances } = require('../src/main/core/instances');
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
const put = (dir, f, buf) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, f), buf); };

(async () => {
  // ---- 1) compat: «||», Quilt, вложенные jar, Forge ----
  assert(C.fabricMatch('>=1.20 <1.20.2 || 1.21.x', '1.21.4') && C.fabricMatch('>=1.20 <1.20.2 || 1.21.x', '1.20.1') && !C.fabricMatch('>=1.20 <1.20.2 || 1.21.x', '1.20.4'), '|| — это ИЛИ');
  let d = tmpdir(); put(d, 'q.jar', fj('qmod', '26.1.x', { fabricloader: '>=99.0' }));
  assert(!C.scan(d, '26.1', 'quilt', { loaderVersion: '0.26.0' }).problems.length, 'на Quilt версия Fabric Loader не сравнивается');
  assert(C.scan(d, '26.1', 'fabric', { loaderVersion: '0.16.0' }).problems.some(p => p.type === 'loaderver'), 'на Fabric сравнивается');
  d = tmpdir(); put(d, 'outer.jar', fj('outer', '26.1.x', { libn: '*' }, { files: { 'META-INF/jars/libn.jar': fj('libn', '*') } }));
  assert(!C.scan(d, '26.1', 'fabric').problems.length, 'зависимость внутри jar (jar-in-jar) не «недостающая»');
  d = tmpdir(); put(d, 'outer.jar', fj('outer', '26.1.x', { libn: '*' }));
  assert(C.scan(d, '26.1', 'fabric').problems.some(p => p.type === 'missing' && p.id === 'libn'));
  d = tmpdir(); put(d, 'fm.jar', forgeMod('forgemod', '${file.jarVersion}', [{ id: 'minecraft', range: '[1.20.1,1.21)' }, { id: 'needlib', range: '[2.0,)' }, { id: 'optlib', mandatory: false, range: '[1,)' }]));
  let pr = C.scan(d, '1.20.1', 'forge').problems;
  assert(pr.length === 1 && pr[0].type === 'missing' && pr[0].id === 'needlib' && pr[0].soft, 'Forge: недостающая обязательная зависимость, необязательная — нет: ' + JSON.stringify(pr));
  put(d, 'nl.jar', forgeMod('needlib', '1.0'));
  pr = C.scan(d, '1.20.1', 'forge').problems; assert(pr.length === 1 && pr[0].type === 'depver' && pr[0].id === 'needlib', 'Forge: версия зависимости: ' + JSON.stringify(pr));
  put(d, 'nl.jar', forgeMod('needlib', '2.5')); assert(!C.scan(d, '1.20.1', 'forge').problems.length, 'Forge: версия подходит');
  assert(C.scan(d, '26.1', 'forge').problems.some(p => p.type === 'wrongmc'), 'Forge: не та версия Minecraft');

  // ---- 2) crash: слабое подозрение ----
  const ca = Crash.analyze('Suspected Mods:\n\tFoo (foo), Version: 1\n');
  assert(ca.length === 1 && ca[0].type === 'suspect' && ca[0].weak === true, 'подозрение из crash-report слабое');
  const cb = Crash.analyze("Mod 'A' (moda) 1.0 requires version 1.0 or later of libz, which is missing!");
  assert(cb.length === 1 && cb[0].type === 'missing' && !cb[0].weak, 'явная причина не слабая: ' + JSON.stringify(cb));

  const tmp = tmpdir();
  const inst = new Instances({ dataDir: tmp, store: { settings: {}, account: () => null }, emit: () => {} });
  const mk = (name, mc = '26.1', loader = 'fabric') => { const i = inst.create({ name, mc, loader }); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return i; };
  const add = (i, f, buf, pid) => { const dir = inst.contentDir(i.id, 'mod'); fs.writeFileSync(path.join(dir, f), buf); const m = inst.meta(i.id); m['mod/' + f] = { size: buf.length, sha1: 'h-' + f, looked: true, project_id: pid, version_id: 'v-' + f, title: pid ? PROJ[pid].title : undefined }; inst.saveMeta(i.id, m); };
  const mods = i => fs.readdirSync(inst.contentDir(i.id, 'mod')).sort();
  const opt = { skipPrepare: true };

  // ---- 3) слабое подозрение никогда не отключает мод ----
  let a = mk('Weak'); add(a, 'weakmod.jar', fj('weakmod', '26.1.x'), 'weak-pid');
  let r = await inst.repairInstance(a.id, { ...opt, extra: [{ type: 'suspect', id: 'weakmod', weak: true }] });
  assert(mods(a).join() === 'weakmod.jar', 'мод не отключён: ' + mods(a));
  assert(r.failed.some(x => x.type === 'suspect' && x.error === 'unconfirmed') && r.verdict === 'unchanged' && !r.rolledBack, JSON.stringify(r));

  // ---- 4) массовое отключение: стоп и откат, сборка не уничтожается ----
  a = mk('Mass'); for (let n = 1; n <= 8; n++) add(a, 'm' + n + '.jar', fj('m' + n, '1.16.5'));
  const orig = mods(a); r = await inst.repairInstance(a.id, opt);
  assert(r.aborted === 'limit' && r.rolledBack && r.verdict === 'rolledback' && JSON.stringify(mods(a)) === JSON.stringify(orig), 'откат после лимита: ' + JSON.stringify(r) + mods(a));
  assert(r.failed.some(x => x.error === 'limit'), 'причина в отчёте');

  // ---- 5) библиотеки не отключаются ----
  a = mk('Prot'); add(a, 'fabric-api.jar', fj('fabric-api', '1.16.5')); add(a, 'ok.jar', fj('okmod', '26.1.x'));
  r = await inst.smartRepair(a.id); assert(r.failed.some(x => x.id === 'fabric-api' && x.error === 'protected') && mods(a).includes('fabric-api.jar'), 'fabric-api цел: ' + JSON.stringify(r) + mods(a));

  // ---- 6) Forge: нет зависимости ≠ отключить мод ----
  a = mk('Forge', '1.20.1', 'forge'); add(a, 'fm.jar', forgeMod('forgemod', '1.0', [{ id: 'needlib', range: '[2.0,)' }]));
  r = await inst.smartRepair(a.id); assert(r.failed.some(x => x.id === 'needlib' && x.error === 'missing') && mods(a).join() === 'fm.jar', 'Forge-мод цел: ' + JSON.stringify(r));

  // ---- 7) каскад: отключили зависимость — отключаются и те, кому она нужна ----
  a = mk('Cascade'); add(a, 'dead.jar', fj('dead', '1.16.5')); add(a, 'nd.jar', fj('needsdead', '26.1.x', { dead: '*' })); add(a, 'fine.jar', fj('fine', '26.1.x'));
  r = await inst.smartRepair(a.id); assert(mods(a).join() === 'dead.jar.disabled,fine.jar,nd.jar.disabled' && r.disabled === 2, 'каскад: ' + mods(a) + JSON.stringify(r));
  assert(!inst.inspect(a.id).problems.length, 'после каскада проблем нет');

  // ---- 8) нет интернета: ничего не отключается «на всякий случай», дубли чинятся локально ----
  online = false; a = mk('Offline'); add(a, 'old.jar', fj('oldmod', '1.16.5')); add(a, 'd1.jar', fj('dupmod', '26.1.x', {}, { version: '1.0' })); add(a, 'd2.jar', fj('dupmod', '26.1.x', {}, { version: '2.0' }));
  r = await inst.smartRepair(a.id); online = true;
  assert(r.failed.some(x => x.id === 'oldmod' && x.error === 'offline') && mods(a).includes('old.jar') && mods(a).includes('d2.jar') && mods(a).includes('d1.jar.disabled'), 'offline: ' + mods(a) + JSON.stringify(r));

  // ---- 9) вердикты и обновление мода ----
  a = mk('Verdict'); add(a, 'sodium.jar', fj('sodium', '1.21.x'), 'sod-pid');
  r = await inst.repairInstance(a.id, opt);
  assert(r.verdict === 'repaired' && !r.after.length && mods(a).includes('sodium-26.jar') && mods(a).includes('sodium.jar.disabled') && r.backup, 'repaired: ' + JSON.stringify(r) + mods(a));
  r = await inst.repairInstance(a.id, opt); assert(r.verdict === 'clean' && !r.fixed.length, 'clean: ' + r.verdict);
  const u = await inst.undoRepair(a.id, inst.repairHistory(a.id)[1].time); assert(u.ok && mods(a).includes('sodium.jar'), 'отмена починки: ' + mods(a));

  // ---- 10) причина из лога вылета: движок ставит недостающую зависимость ----
  a = mk('Crash'); add(a, 'a.jar', fj('moda', '26.1.x'));
  let info = await inst.handleCrash(a.id, "Mod 'A' (moda) 1.0 requires version 1.0 or later of libz, which is missing!", 0);
  assert(info.fixed.some(x => x.id === 'libz' && x.action === 'installed') && mods(a).includes('libz-1.jar') && mods(a).includes('a.jar'), 'зависимость из лога: ' + JSON.stringify(info) + mods(a));
  // нет причины в логе — моды всё равно сверяются с версией игры
  a = mk('Crash2'); add(a, 'sodium.jar', fj('sodium', '1.21.x'), 'sod-pid');
  info = await inst.handleCrash(a.id, 'just a crash', 0); assert(info.fixed.some(x => x.id === 'sodium' && x.action === 'updated'), 'без причины в логе: ' + JSON.stringify(info));

  // ---- 11) план без изменений на диске ----
  a = mk('Plan'); add(a, 'sodium.jar', fj('sodium', '1.21.x'), 'sod-pid'); const before = mods(a);
  const pl = inst.repairPlan(a.id); assert(pl.length === 1 && pl[0].type === 'wrongmc' && JSON.stringify(mods(a)) === JSON.stringify(before), 'план: ' + JSON.stringify(pl));

  // ---- 12) остановка по сигналу (таймаут перед запуском игры): новых шагов нет, файлы не тронуты ----
  a = mk('Cancel'); add(a, 'sodium.jar', fj('sodium', '1.21.x'), 'sod-pid');
  r = await inst.smartRepair(a.id, { cancel: { stop: true } }); assert(r.aborted === 'cancel' && !r.fixed.length && mods(a).join() === 'sodium.jar', 'cancel: ' + JSON.stringify(r) + mods(a));
  // ---- 13) предпусковая починка делает точку восстановления и чинит ----
  a = mk('Pre'); add(a, 'sodium.jar', fj('sodium', '1.21.x'), 'sod-pid');
  const pf = await inst.preflight(a.id); assert(pf.fixed.some(x => x.id === 'sodium' && x.action === 'updated'), 'preflight: ' + JSON.stringify(pf));
  assert(fs.readdirSync(path.join(inst.path(a.id), 'backups')).some(n => /^snap-/.test(n)), 'точка восстановления перед предпусковой починкой');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('OK repair');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
