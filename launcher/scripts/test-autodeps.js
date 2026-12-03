// Установка мода: зависимости, о которых Modrinth не знает (Rats → Citadel), докачиваются по jar; игрок видит список.   node scripts/test-autodeps.js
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



const ntoml = (id, ver, deps = '') => zip({ 'META-INF/neoforge.mods.toml': `modLoader="javafml"\n[[mods]]\nmodId="${id}"\nversion="${ver}"\n[[dependencies.${id}]]\nmodId="minecraft"\ntype="required"\nversionRange="[1.21.1,1.22)"\n${deps}` });
(async () => {
  const mkv = (file, buf, deps = []) => { const url = 'http://x/' + file; FILES[url] = buf; return { id: 'v-' + file, version_number: '1.0', version_type: 'release', date_published: '2026-01-01', game_versions: ['1.21.1'], loaders: ['neoforge'], dependencies: deps, files: [{ primary: true, url, filename: file, size: buf.length, hashes: { sha1: 'h-' + file } }] }; };
  const dep = (id, to) => `[[dependencies.${id}]]\nmodId="${to}"\ntype="required"\nversionRange="[1,)"\n`;
  PROJ.citadel = { slug: 'citadel', title: 'Citadel' }; VERS.citadel = [mkv('citadel-1.jar', ntoml('citadel', '2.0'))];
  PROJ.rats = { slug: 'rats', title: 'Rats' }; VERS.rats = [mkv('rats-1.jar', ntoml('rats', '1.0', dep('rats', 'citadel')))];           // Modrinth о зависимости молчит
  PROJ.ghost = { slug: 'ghost', title: 'Ghost' }; VERS.ghost = [mkv('ghost-1.jar', ntoml('ghost', '1.0', dep('ghost', 'nolib')))];
  PROJ.withdep = { slug: 'withdep', title: 'WithDep' }; VERS.withdep = [mkv('withdep-1.jar', ntoml('withdep', '1.0', dep('withdep', 'citadel')), [{ project_id: 'citadel', dependency_type: 'required' }])];
  const mkI = () => { const inst = new Instances({ dataDir: tmpdir(), store: { settings: {}, account: () => null }, emit: () => {} }); const ev = []; inst.emit = (ch, d) => { if (ch === 'deps') ev.push(d); }; const i = inst.create({ name: 'n' + Math.random(), mc: '1.21.1', loader: 'neoforge' }); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return { inst, i, ev, dir: inst.contentDir(i.id, 'mod') }; };
  { const { inst, i, ev, dir } = mkI(); await inst.installProject(i.id, 'rats');
    assert(fs.readdirSync(dir).includes('citadel-1.jar'), 'Citadel докачан по зависимости из jar: ' + fs.readdirSync(dir));
    assert(ev.length === 1 && ev[0].title === 'Rats' && ev[0].installed.includes('Citadel') && !ev[0].missing.length, JSON.stringify(ev));
    assert(!inst.inspect(i.id).problems.length, 'проверка сборки чистая'); }
  { const { inst, i, ev, dir } = mkI(); await inst.installProject(i.id, 'ghost');
    assert(fs.readdirSync(dir).includes('ghost-1.jar') && ev.length === 1 && ev[0].missing.join() === 'nolib' && !ev[0].installed.length, 'не найденное — в списке «поставь вручную»: ' + JSON.stringify(ev)); }
  { const { inst, i, ev, dir } = mkI(); await inst.installProject(i.id, 'withdep');
    assert(ev.length === 1 && ev[0].installed.join() === 'Citadel', 'зависимость из метаданных Modrinth — тоже в окошке: ' + JSON.stringify(ev)); }
  { const { inst, i, ev, dir } = mkI(); await inst.installProject(i.id, 'citadel'); assert(ev.length === 0, 'нет зависимостей — окошка нет'); }
  console.log('OK autodeps');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
