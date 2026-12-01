// Починка с проверкой запуском (игра подменена): запустилась — «починено», нет — откат и причина.   node scripts/test-verify.js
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


const mcm = require('../src/main/core/mc');
// подставная «игра»: смотрит на моды в папке и ведёт себя как настоящая
let launches = 0, mode = 'normal';
const REG = new Map();
mcm.launch = async ({ inst, log, onExit }) => {
  launches++;
  let files = []; try { files = fs.readdirSync(REG.get(inst.id).contentDir(inst.id, 'mod')); } catch (_) {}
  const act = files.filter(f => /\.jar$/.test(f));
  const child = { pid: 0, kill() { setImmediate(() => onExit(143)); } };
  setTimeout(() => {
    if (act.some(f => f.startsWith('crashy'))) { log("[main/ERROR]: Mixin apply failed crashy.mixins.json:Foo from mod crashy"); log('Game crashed'); return onExit(1); }
    if (mode === 'always') { log('Unknown fatal error'); return onExit(1); }
    log('[Render thread/INFO]: Sound engine started');
  }, 5);
  return child;
};
(async () => {
  const mkI = (settings = { selected: 'a' }) => { const n = new Instances({ dataDir: tmpdir(), store: { settings: { perfMonitor: false, preflight: false, compatCheck: false, ...settings }, account: id => id === 'a' ? { id: 'a', p: 'test', name: 'T', accessToken: 'x', testUntil: Date.now() + 36e5 } : null }, emit: () => {} }); n.prepare = async id => { const i = n.read(id); i.versionId = 'fake'; n.write(i); return i; }; return n; };
  const mk = (inst, loader = 'fabric', mc = '26.1') => { const i = inst.create({ name: 'V' + Math.random(), mc, loader }); REG.set(i.id, inst); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return [i, inst.contentDir(i.id, 'mod')]; };
  const ls = d => fs.readdirSync(d).sort().join();
  const opt = { skipPrepare: true, settleMs: 20, aliveMs: 2000 };
  // 1) статическая починка хватило, игра запустилась → verified
  { const inst = mkI(); const [i, d] = mk(inst); put(d, 'a.jar', fj('moda', '26.1.x', { libz: '*' }));
    const r = await inst.repairVerified(i.id, opt);
    assert(r.verdict === 'verified' && r.launches.length === 1 && r.launches[0].why === 'menu', JSON.stringify(r.launches) + r.verdict);
    assert(ls(d).includes('libz-1.jar') && !inst.running.has(i.id), 'игра остановлена, зависимость на месте: ' + ls(d));
  }
  // 2) игра падает из-за мода, который статически «чистый»: причина из лога → отключили → запустилась
  { const inst = mkI(); const [i, d] = mk(inst); put(d, 'crashy.jar', fj('crashy', '26.1.x')); put(d, 'ok.jar', fj('ok', '26.1.x'));
    const r = await inst.repairVerified(i.id, opt);
    assert(r.verdict === 'verified' && r.launches.length === 2 && !r.launches[0].ok, JSON.stringify(r.launches) + r.verdict);
    assert(ls(d) === 'crashy.jar.disabled,ok.jar', ls(d));
  }
  // 3) причина неизвестна, игра падает всегда → откат до состояния ДО починки
  { const inst = mkI(); const [i, d] = mk(inst); mode = 'always'; put(d, 'a.jar', fj('moda', '26.1.x', { libz: '*' })); put(d, 'old.jar', fj('oldmod', '1.16.5')); const before = ls(d);
    const r = await inst.repairVerified(i.id, opt); mode = 'normal';
    assert(r.verdict === 'launchFailed' && r.rolledBack && ls(d) === before, r.verdict + ' ' + ls(d));
    assert(inst.repairHistory(i.id)[0].verdict === 'launchFailed', 'в истории');
  }
  // 4) проверить запуском нельзя (нет аккаунта) → починка остаётся, вердикт launchError
  { const inst = mkI({ selected: null }); const [i, d] = mk(inst); put(d, 'a.jar', fj('moda', '26.1.x', { libz: '*' }));
    const r = await inst.repairVerified(i.id, opt);
    assert(r.verdict === 'launchError' && r.launchError === 'noaccount' && ls(d).includes('libz-1.jar'), r.verdict + r.launchError + ls(d));
  }
  // 5) игра запущена — чинить нельзя
  { const inst = mkI(); const [i] = mk(inst); inst.running.set(i.id, {}); let e = ''; try { await inst.repairVerified(i.id, opt); } catch (x) { e = x.message; } assert(e === 'busy'); }
  console.log('OK verify');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
