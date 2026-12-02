// CustomSkinLoader: ставится в сборки с модами, конфиг Mojang + Ely.by, нет сети — повтор позже, vanilla не трогаем.   node scripts/test-skin.js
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
  const mkI = (st = {}) => new Instances({ dataDir: tmpdir(), store: { settings: { skinLoader: true, ...st }, account: () => null }, emit: () => {} });
  const mk = (inst, loader = 'fabric') => { const i = inst.create({ name: 'S' + Math.random(), mc: '1.21.1', loader }); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return i; };
  let net = true, calls = 0;
  PROJ['csl-pid'] = { slug: 'customskinloader', title: 'CustomSkinLoader' }; VERS['csl-pid'] = [mkv('csl-pid', 'csl-1.jar', '1.21.x')];
  MR.versions = async pid => { calls++; if (!net) throw new Error('offline'); return pid === 'customskinloader' || pid === 'csl-pid' ? VERS['csl-pid'] : []; };
  MR.best = l => l[0];
  { const inst = mkI(), i = mk(inst); const cfgf = path.join(inst.game(i.id), 'CustomSkinLoader', 'CustomSkinLoader.json');
    net = false; assert(await inst.ensureSkinLoader(i.id) === null); assert(!inst.read(i.id).cslTried, 'без сети попытка не «сгорает»');
    net = true; const r = await inst.ensureSkinLoader(i.id); assert(r && r.title === 'CustomSkinLoader', 'поставлен: ' + JSON.stringify(r));
    const cfg = JSON.parse(fs.readFileSync(cfgf, 'utf8')); assert.deepStrictEqual(cfg.loadlist.map(x => x.type), ['MojangAPI', 'ElyByAPI'], 'Mojang, затем Ely.by');
    const n = calls; assert(await inst.ensureSkinLoader(i.id) === null && calls === n, 'повторно не спрашиваем сеть');
  }
  { const inst = mkI(), i = mk(inst); const f = path.join(inst.game(i.id), 'CustomSkinLoader', 'CustomSkinLoader.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{"mine":1}');
    await inst.ensureSkinLoader(i.id); assert.strictEqual(fs.readFileSync(f, 'utf8'), '{"mine":1}', 'настройки игрока не затираются'); }
  { const inst = mkI(), i = mk(inst, 'vanilla'); calls = 0; assert(await inst.ensureSkinLoader(i.id) === null && calls === 0, 'vanilla: мод не нужен'); }
  { const inst = mkI({ skinLoader: false }), i = mk(inst); calls = 0; assert(await inst.ensureSkinLoader(i.id) === null && calls === 0, 'выключено в настройках'); }
  { const inst = mkI({ preflight: false }), i = mk(inst); const r = await inst.preflight(i.id); assert(r.fixed.some(x => x.type === 'skin'), 'скин-мод ставится и при выключенной автопроверке'); }
  // по умолчанию мод не ставится, а ранее поставленный лаунчером отключается (скин хоста LAN)
  { const inst = mkI(), i = mk(inst); await inst.ensureSkinLoader(i.id); const dir = inst.contentDir(i.id, 'mod'); assert(fs.readdirSync(dir).includes('csl-1.jar'));
    inst.store.settings.skinLoader = undefined; const r = await inst.ensureSkinLoader(i.id); assert(r && r.off, 'отключён'); assert(fs.readdirSync(dir).includes('csl-1.jar.disabled') && !fs.readdirSync(dir).includes('csl-1.jar'), fs.readdirSync(dir).join());
    assert(await inst.ensureSkinLoader(i.id) === null, 'повторно ничего'); }
  { const inst = mkI({ skinLoader: undefined }), i = mk(inst); calls = 0; assert(await inst.ensureSkinLoader(i.id) === null && calls === 0 && !fs.readdirSync(inst.contentDir(i.id, 'mod')).length, 'по умолчанию не ставится'); }
  { const inst = mkI(), i = mk(inst); const dir = inst.contentDir(i.id, 'mod'); fs.writeFileSync(path.join(dir, 'own.jar'), fj('customskinloader', '1.21.x')); inst.store.settings.skinLoader = undefined; assert(await inst.ensureSkinLoader(i.id) === null && fs.readdirSync(dir).includes('own.jar'), 'чужой (свой) мод не трогаем'); }
  console.log('OK skin');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
