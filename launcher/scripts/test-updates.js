// Vox Update Center: отчёт по сборкам, безопасное обновление (только релизы, проверка jar, откат при новых проблемах, отмена).   node scripts/test-updates.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const U = require('../src/main/core/util'), MR = require('../src/main/core/modrinth');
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
const jar = (id, version, mc, deps = {}, extra = {}) => zip({ 'fabric.mod.json': JSON.stringify({ id, version, depends: { minecraft: mc, ...deps }, ...extra }) });
const FILES = {}, PROJ = { 'sodium-pid': { slug: 'sodium', title: 'Sodium' }, 'iris-pid': { slug: 'iris', title: 'Iris' } }, VERS = {};
const mkver = (pid, file, vn, date, jarBuf) => { const url = 'http://x/' + file; FILES[url] = jarBuf; return { id: 'v-' + file, project_id: pid, version_number: vn, version_type: 'release', date_published: date, game_versions: ['26.1'], files: [{ primary: true, filename: file, url, hashes: { sha1: 'h-' + file }, size: jarBuf.length }], dependencies: [] }; };
let online = true;
MR.project = async id => { if (!PROJ[id]) throw new Error('404'); return { id, project_type: 'mod', icon_url: '', ...PROJ[id] }; };
MR.versions = async id => VERS[id] || [];
MR.version = async id => Object.values(VERS).flat().find(v => v.id === id);
MR.projects = async () => []; MR.lookupHashes = async () => ({}); MR.search = async () => ({ hits: [] });
U.fetchJSON = async () => { if (!online) throw new Error('offline'); return {}; };
U.download = async (url, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, FILES[url] || Buffer.from('x')); return true; };
const { Instances } = require('../src/main/core/instances');

const events = [];
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'up-')), mc = require('../src/main/core/mc');
  const inst = new Instances({ dataDir: tmp, store: { settings: {}, account: () => null }, emit: (ch, d) => events.push([ch, d]) });
  mc.manifest = async () => ({ versions: [{ id: '26.2', type: 'release' }, { id: '26.1', type: 'release' }] });
  const mk = name => { const i = inst.create({ name, mc: '26.1', loader: 'fabric' }); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return i; };
  const putf = (i, f, buf, pid) => { const dir = inst.contentDir(i.id, 'mod'); fs.writeFileSync(path.join(dir, f), buf); const m = inst.meta(i.id); m['mod/' + f] = { size: buf.length, sha1: 'h-' + f, looked: true, project_id: pid, version_id: 'v-' + f, title: PROJ[pid].title, slug: PROJ[pid].slug, version: '1.0' }; inst.saveMeta(i.id, m); };
  const mods = i => fs.readdirSync(inst.contentDir(i.id, 'mod')).sort();
  Object.assign(PROJ, { 'a-pid': { slug: 'a', title: 'Alpha' }, 'b-pid': { slug: 'b', title: 'Beta' }, 'c-pid': { slug: 'c', title: 'Gamma' } });
  let NEXT = {}; MR.updateHashes = async hashes => { if (NEXT.fail) throw new Error('offline'); const out = {}; for (const h of hashes) if (NEXT[h]) out[h] = NEXT[h]; return out; };
  const nv = (pid, file, vn, buf, type = 'release') => ({ ...mkver(pid, file, vn, '2026-05-01', buf), version_type: type });
  const setup = () => {
    const a = mk('U'); putf(a, 'a-1.jar', jar('a', '1.0', '26.1.x'), 'a-pid'); putf(a, 'b-1.jar', jar('b', '1.0', '26.1.x'), 'b-pid'); putf(a, 'c-1.jar', jar('c', '1.0', '26.1.x'), 'c-pid');
    VERS['a-pid'] = [nv('a-pid', 'a-2.jar', '2.0', jar('a', '2.0', '26.1.x'))]; VERS['b-pid'] = [nv('b-pid', 'b-2b.jar', '2.0-beta', jar('b', '2.0', '26.1.x'), 'beta')];
    MR.version = async id => Object.values(VERS).flat().find(v => v.id === id);
    NEXT = { 'h-a-1.jar': VERS['a-pid'][0], 'h-b-1.jar': VERS['b-pid'][0] };           // у Gamma обновлений нет
    return a;
  };

  // ---- 1) отчёт: стабильные и нестабильные обновления различаются; игра сама не обновляется ----
  const a = setup(), b0 = mk('Offline'); const snap = mods(a);
  let rep = await inst.updatesReport(); let row = rep.instances.find(r => r.id === a.id);
  assert.deepStrictEqual(row.updates.map(u => [u.title, u.to, u.stable]).sort(), [['Alpha', '2.0', true], ['Beta', '2.0-beta', false]]);
  assert(row.updates.find(u => u.title === 'Alpha').major, 'смена главной версии помечена'); assert.strictEqual(row.newGame, '26.2'); assert.strictEqual(rep.latestGame, '26.2'); assert.deepStrictEqual(mods(a), snap, 'отчёт ничего не меняет');
  assert.deepStrictEqual(rep.instances.find(r => r.id === b0.id).updates, []);
  // ---- 2) без сети: ошибка в строке сборки, остальное работает ----
  NEXT.fail = true; rep = await inst.updatesReport(); assert(rep.instances.find(r => r.id === a.id).error && !rep.instances.find(r => r.id === b0.id).error); NEXT.fail = false;
  // ---- 3) по умолчанию — только релизы; бета ждёт явного разрешения; старый файл перенесён, не удалён ----
  let r = await inst.applyModUpdates(a.id); assert.deepStrictEqual(r.updated.map(u => u.title), ['Alpha']); assert.deepStrictEqual(r.skipped.map(s => [s.title, s.reason]), [['Beta', 'unstable']]);
  assert.deepStrictEqual(mods(a), ['a-2.jar', 'b-1.jar', 'c-1.jar']);
  const tr = inst.trashList(a.id); assert(tr.some(x => x.file === 'a-1.jar' && x.reason === 'replaced'), 'старый файл сохранён в корзине');
  assert.strictEqual(inst.meta(a.id)['mod/a-2.jar'].version, '2.0'); assert(!inst.meta(a.id)['mod/a-1.jar']);
  // ---- 4) отмена возвращает как было ----
  const h = inst.repairHistory(a.id)[0]; assert(h.notes.includes('updatecenter') && h.fixed[0].type === 'update');
  await inst.undoRepair(a.id, h.time); assert.deepStrictEqual(mods(a), snap);
  // ---- 5) бета с явным разрешением; выбор отдельных файлов ----
  r = await inst.applyModUpdates(a.id, ['b-1.jar'], { allowUnstable: true }); assert.deepStrictEqual(r.updated.map(u => u.title), ['Beta']); assert.deepStrictEqual(mods(a), ['a-1.jar', 'b-2b.jar', 'c-1.jar']); assert.strictEqual(inst.meta(a.id)['mod/b-2b.jar'].vtype, 'beta');
  // ---- 6) новая версия не подходит по своему jar → пропущена, старая на месте, мусора нет ----
  const a2 = setup(); VERS['a-pid'] = [nv('a-pid', 'a-3.jar', '3.0', jar('a', '3.0', '1.19'))]; NEXT = { 'h-a-1.jar': VERS['a-pid'][0] }; const s2 = mods(a2);
  r = await inst.applyModUpdates(a2.id); assert.deepStrictEqual([r.updated.length, r.skipped.map(s => s.reason)], [0, ['incompat']]); assert.deepStrictEqual(mods(a2), s2);
  // ---- 7) обновление создаёт новую проблему (мод стал требовать отсутствующий) → всё откатывается ----
  const a3 = setup(); VERS['a-pid'] = [nv('a-pid', 'a-4.jar', '4.0', jar('a', '4.0', '26.1.x', { 'needed-lib': '*' }))]; NEXT = { 'h-a-1.jar': VERS['a-pid'][0] }; const s3 = mods(a3);
  r = await inst.applyModUpdates(a3.id); assert(r.rolledBack && r.updated.length === 0 && r.newProblems.some(p => /missing\|needed-lib/.test(p))); assert.deepStrictEqual(mods(a3), s3); assert.strictEqual(inst.repairHistory(a3.id).length, 0, 'неудавшееся обновление в историю как «сделано» не попадает');
  // ---- 8) нет обновлений / игра запущена ----
  const a4 = setup(); NEXT = {}; r = await inst.applyModUpdates(a4.id); assert.deepStrictEqual([r.updated.length, r.rolledBack], [0, false]);
  const a5 = setup(); inst.running.set(a5.id, {}); await assert.rejects(inst.applyModUpdates(a5.id), /busy|running/); inst.running.delete(a5.id);
  console.log('updates: ok');
})().catch(e => { console.error(e); process.exit(1); });
