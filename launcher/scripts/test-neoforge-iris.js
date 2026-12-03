// NeoForge: Iris требует определённую линейку Sodium — ставится подходящий Sodium, а не самый новый; версии «beta.4 новее beta.2».   node scripts/test-neoforge-iris.js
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



const R = require('../src/main/core/resolver');
const ntoml = (id, ver, deps = '') => zip({ 'META-INF/neoforge.mods.toml': `modLoader="javafml"\n[[mods]]\nmodId="${id}"\nversion="${ver}"\n[[dependencies.${id}]]\nmodId="minecraft"\ntype="required"\nversionRange="[1.21.1,1.22)"\n${deps}` });
(async () => {
  assert(C.cmpVer('0.6.0-beta.4', '0.6.0-beta.2') > 0 && C.cmpVer('0.6.0-rc.1', '0.6.0-beta.9') > 0 && C.cmpVer('0.6.0', '0.6.0-rc.1') > 0, 'пререлизы сравниваются по номеру');
  const tmp = tmpdir(), dir = path.join(tmp, 'mods'); fs.mkdirSync(dir);
  // Iris требует Sodium [0.6.1,0.7); стоит Sodium 0.7.0
  const iris = path.join(tmp, 'iris.jar'); fs.writeFileSync(iris, ntoml('iris', '1.8.1', '[[dependencies.iris]]\nmodId="sodium"\ntype="required"\nversionRange="[0.6.1,0.7)"\n'));
  fs.writeFileSync(path.join(dir, 'sodium.jar'), ntoml('sodium', '0.7.0+mc1.21.1'));
  let p = R.depProblems(iris, dir); assert(p.length === 1 && p[0].kind === 'dep' && p[0].id === 'sodium', 'Iris не подходит к Sodium 0.7.0: ' + JSON.stringify(p));
  fs.writeFileSync(path.join(dir, 'sodium.jar'), ntoml('sodium', '0.6.13+mc1.21.1')); assert(R.depProblems(iris, dir).length === 0, 'Sodium 0.6.13 подходит');
  // обратное направление: ставим Sodium 0.7.0, когда Iris уже стоит
  fs.rmSync(path.join(dir, 'sodium.jar')); fs.copyFileSync(iris, path.join(dir, 'iris.jar'));
  const sod = path.join(tmp, 'sodium-new.jar'); fs.writeFileSync(sod, ntoml('sodium', '0.7.0+mc1.21.1'));
  p = R.depProblems(sod, dir); assert(p.some(x => x.kind === 'rev' && x.id === 'iris'), 'новый Sodium сломал бы Iris: ' + JSON.stringify(p));
  // полный сценарий: в Modrinth два Sodium — новый (0.7.0) и подходящий (0.6.13). Ставится подходящий.
  const inst = new Instances({ dataDir: tmpdir(), store: { settings: {}, account: () => null }, emit: () => {} });
  const i = inst.create({ name: 'neo', mc: '1.21.1', loader: 'neoforge' }); const d2 = inst.contentDir(i.id, 'mod'); fs.mkdirSync(d2, { recursive: true });
  fs.copyFileSync(iris, path.join(d2, 'iris.jar'));
  const mkn = (ver, file) => { const url = 'http://x/' + file; FILES[url] = ntoml('sodium', ver); return { id: 'v-' + file, version_number: ver, version_type: 'release', date_published: ver.startsWith('0.7') ? '2026-02-01' : '2026-01-01', game_versions: ['1.21.1'], loaders: ['neoforge'], dependencies: [], files: [{ primary: true, url, filename: file, size: FILES[url].length, hashes: { sha1: 'h-' + file } }] }; };
  PROJ['sodium-pid'] = { slug: 'sodium', title: 'Sodium' }; VERS['sodium-pid'] = [mkn('0.7.0+mc1.21.1', 'sodium-0.7.0.jar'), mkn('0.6.13+mc1.21.1', 'sodium-0.6.13.jar')];
  await inst.installProject(i.id, 'sodium-pid');
  const files = fs.readdirSync(d2).sort(); assert(files.includes('sodium-0.6.13.jar') && !files.includes('sodium-0.7.0.jar'), 'выбрана версия Sodium, подходящая Iris: ' + files);
  assert(!inst.inspect(i.id).problems.length, 'проверка сборки чистая: ' + JSON.stringify(inst.inspect(i.id).problems));
  console.log('OK neoforge-iris');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
