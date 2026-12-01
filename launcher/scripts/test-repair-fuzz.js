// Случайные сборки (fuzz): инварианты починки — не хуже, лимит отключений, идемпотентность, здоровые моды целы.   node scripts/test-repair-fuzz.js [seed]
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


let seed = +process.argv[2] || 1; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, pick = a => a[Math.floor(rnd() * a.length)];
(async () => {
  let bugs = 0;
  for (let round = 0; round < 40; round++) {
    const tmp = tmpdir(), inst = new Instances({ dataDir: tmp, store: { settings: {}, account: () => null }, emit: () => {} });
    const loader = pick(['fabric', 'quilt', 'forge']), mc = loader === 'forge' ? '1.20.1' : '26.1';
    const i = inst.create({ name: 'F' + round, mc, loader }); const dir = inst.contentDir(i.id, 'mod'); fs.mkdirSync(dir, { recursive: true });
    const n = 5 + Math.floor(rnd() * 40), healthy = new Set(), dupg = new Set(), ids = [];
    for (let k = 0; k < n; k++) {
      const id = 'm' + k, r = rnd(); ids.push(id);
      const good = loader === 'forge' ? '[1.20.1,1.21)' : '26.1.x', bad = loader === 'forge' ? '[1.16.5]' : '1.16.5';
      const mkm = (mcr, deps = []) => loader === 'forge' ? forgeMod(id, '1.0', [{ id: 'minecraft', range: mcr }, ...deps]) : fj(id, mcr, Object.fromEntries(deps.map(d => [d.id, '*'])));
      if (r < 0.6) { put(dir, id + '.jar', mkm(good)); healthy.add(id); }
      else if (r < 0.75) put(dir, id + '.jar', mkm(bad));
      else if (r < 0.9) put(dir, id + '.jar', mkm(good, [{ id: pick([...ids, 'ghost' + k]) === id ? 'ghostx' : pick(['ghost' + k, ids[Math.floor(rnd() * ids.length)]]) }]));
      else { put(dir, id + '.jar', mkm(good)); put(dir, id + '-dup.jar', mkm(good)); dupg.add(id); }
    }
    const before = fs.readdirSync(dir).length;
    let rep; try { rep = await inst.repairInstance(i.id, { skipPrepare: true }); } catch (e) { console.log('THROW', round, e.stack); bugs++; continue; }
    const again = await inst.repairInstance(i.id, { skipPrepare: true });
    const lim = Math.max(3, Math.ceil(before * 0.25));
    const prob = c => { console.log('BUG round', round, loader, n + ' mods', c, JSON.stringify({ v: rep.verdict, b: rep.before.length, a: rep.after.length, dis: rep.disabled, ab: rep.aborted, again: again.verdict, ar: again.after.length, fx: rep.failed.slice(0, 3) })); bugs++; };
    if (rep.after.length > rep.before.length) prob('worse');
    if (rep.disabled > lim) prob('over limit ' + lim);
    if (!['limit', 'cancel'].includes(rep.aborted) && !rep.rolledBack && again.fixed.length) prob('not idempotent: ' + JSON.stringify(again.fixed.slice(0, 3)));
    if (rep.verdict === 'repaired' && again.before.length) prob('repaired but problems remain');
    const files = fs.readdirSync(dir);
    for (const f of files) if (/\.jar\.disabled$/.test(f)) { const id = f.replace(/-dup/, '').replace('.jar.disabled', ''); if (healthy.has(id) && !dupg.has(id) && !/-dup/.test(f) && !rep.rolledBack) prob('healthy disabled ' + f); }
    for (const id of [...healthy, ...dupg]) if (!files.some(f => f === id + '.jar' || f === id + '-dup.jar')) prob('healthy mod lost ' + id);
  }
  console.log(bugs ? 'BUGS ' + bugs : 'OK repair-fuzz'); if (bugs) process.exit(1);
})().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
