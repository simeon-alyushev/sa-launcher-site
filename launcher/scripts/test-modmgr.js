// Advanced Mod Manager: типы проблем, безопасная замена только после подтверждения, отмена.   node scripts/test-modmgr.js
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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-'));
  const inst = new Instances({ dataDir: tmp, store: { settings: {}, account: () => null }, emit: (ch, d) => events.push([ch, d]) });
  const mk = name => { const i = inst.create({ name, mc: '26.1', loader: 'fabric' }); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return i; };
  const putf = (i, f, buf, pid, extra = {}) => { const dir = inst.contentDir(i.id, 'mod'); fs.writeFileSync(path.join(dir, f), buf); const m = inst.meta(i.id); m['mod/' + f] = { size: buf.length, sha1: 'h-' + f, looked: true, project_id: pid, version_id: pid ? 'v-' + f : undefined, title: pid ? PROJ[pid].title : undefined, slug: pid ? PROJ[pid].slug : undefined, version: '0', ...extra }; inst.saveMeta(i.id, m); };
  const mods = i => fs.readdirSync(inst.contentDir(i.id, 'mod')).sort();
  const rowOf = (rep, f) => rep.rows.find(r => r.file === f), types = r => r.issues.map(x => x.type).sort();

  // ---- 1) все типы проблем различаются ----
  const a = mk('A');
  putf(a, 'ok.jar', jar('okmod', '1.0', '26.1.x'));
  putf(a, 'needlib.jar', jar('needlib', '1.0', '26.1.x', { 'fabric-api': '*' }));
  putf(a, 'needdep.jar', jar('needdep', '1.0', '26.1.x', { 'some-mod': '*' }));
  putf(a, 'old.jar', jar('oldmod', '1.0', '1.19'));
  putf(a, 'base.jar', jar('basemod', '1.0', '26.1.x')); putf(a, 'user.jar', jar('usermod', '1.0', '26.1.x', { basemod: '>=2.0' }));
  putf(a, 'boom.jar', jar('boom', '1.0', '26.1.x', {}, { breaks: { victim: '*' } })); putf(a, 'victim.jar', jar('victim', '1.0', '26.1.x'));
  putf(a, 'dup1.jar', jar('dupmod', '1.0', '26.1.x')); putf(a, 'dup2.jar', jar('dupmod', '1.1', '26.1.x'));
  putf(a, 'optifine.jar', jar('optifine', '1', '26.1.x')); putf(a, 'sodium.jar', jar('sodium', '1', '26.1.x'));
  putf(a, 'beta.jar', jar('betamod', '1.0', '26.1.x'), null, { vtype: 'beta' });
  putf(a, 'junk.jar', zip({ 'x.txt': 'y' }));
  putf(a, 'off.jar.disabled', jar('offmod', '1.0', '1.19'));
  const rep = await inst.modReport(a.id);
  assert.deepStrictEqual([types(rowOf(rep, 'ok.jar')), rowOf(rep, 'ok.jar').status], [[], 'ok']);
  assert.deepStrictEqual(types(rowOf(rep, 'needlib.jar')), ['missinglib']);               // библиотека — отдельный тип
  assert.deepStrictEqual(types(rowOf(rep, 'needdep.jar')), ['missingdep']);               // обычный мод — отдельный тип
  assert.deepStrictEqual(types(rowOf(rep, 'old.jar')), ['incompat']);
  assert.deepStrictEqual(types(rowOf(rep, 'user.jar')), ['depver']);
  assert(types(rowOf(rep, 'boom.jar')).includes('conflict') && types(rowOf(rep, 'victim.jar')).includes('conflict'));
  assert(types(rowOf(rep, 'dup1.jar')).includes('dup') && types(rowOf(rep, 'dup2.jar')).includes('dup'));
  assert.deepStrictEqual([types(rowOf(rep, 'optifine.jar')), rowOf(rep, 'optifine.jar').status], [['potential'], 'warn']);   // возможный конфликт — не ошибка
  assert.deepStrictEqual([types(rowOf(rep, 'beta.jar')), rowOf(rep, 'beta.jar').status], [['unstable'], 'warn']);
  assert.deepStrictEqual([types(rowOf(rep, 'junk.jar')), rowOf(rep, 'junk.jar').status], [['unknown'], 'warn']);
  assert.deepStrictEqual([rowOf(rep, 'off.jar.disabled').status, rowOf(rep, 'off.jar.disabled').issues.length], ['off', 0]);
  assert(rowOf(rep, 'old.jar').status === 'bad' && rep.counts.bad >= 6 && rep.counts.off === 1);

  // ---- 2) план ничего не меняет и не скачивает ----
  VERS['sodium-pid'] = [mkver('sodium-pid', 'sodium-2.jar', '2.0', '2026-03-01', jar('sodium', '2.0', '26.1.x')), mkver('sodium-pid', 'sodium-1.jar', '1.0', '2026-01-01', jar('sodium', '1.0', '26.1.x'))];
  const b = mk('B'); putf(b, 'sodium-1.jar', jar('sodium', '1.0', '26.1.x'), 'sodium-pid'); putf(b, 'other.jar', jar('other', '1.0', '26.1.x'));
  const snap = mods(b); let dl = 0; const od = U.download; U.download = async (...x) => { dl++; return od(...x); };
  const plan = await inst.replacePlan(b.id, 'sodium-1.jar');
  assert.deepStrictEqual([plan.kind, plan.to.version, plan.unstable], ['version', '2.0', false]); assert.deepStrictEqual(mods(b), snap); assert.strictEqual(dl, 0);
  assert.strictEqual((await inst.replacePlan(b.id, 'other.jar')).kind, 'none');            // замены нет → честно «none», ничего не выдумывается
  // ---- 3) рабочие моды сами не заменяются: умная починка чистой сборки их не трогает ----
  const rr = await inst.repairInstance(b.id); assert.deepStrictEqual(mods(b), snap, 'починка не обновляет работающие моды'); assert.strictEqual(dl, 0);
  // ---- 4) применение после подтверждения: новый файл, старый .disabled (не удалён), запись в истории ----
  const ap = await inst.replaceApply(b.id, 'sodium-1.jar', plan);
  assert.deepStrictEqual(mods(b), ['other.jar', 'sodium-1.jar.disabled', 'sodium-2.jar']); assert(ap.ok);
  const h = inst.repairHistory(b.id)[0]; assert(h && h.backup && h.fixed[0].action === 'updated' && h.notes.includes('modmgr'));
  // ---- 5) отмена возвращает как было ----
  await inst.undoRepair(b.id, h.time); assert.deepStrictEqual(mods(b), snap);
  // ---- 6) негодная версия: проверка jar не прошла → ничего не изменилось, мусор убран ----
  VERS['sodium-pid'].unshift(mkver('sodium-pid', 'sodium-3.jar', '3.0', '2026-04-01', jar('sodium', '3.0', '1.19')));
  const bad = { kind: 'version', versionId: 'v-sodium-3.jar' }; await assert.rejects(inst.replaceApply(b.id, 'sodium-1.jar', bad), /incompat/); assert.deepStrictEqual(mods(b), snap);
  // версия чужого проекта и подмена имени файла отвергаются
  PROJ['iris-pid'] = { slug: 'iris', title: 'Iris' }; VERS['iris-pid'] = [mkver('iris-pid', 'iris-1.jar', '1.0', '2026-01-01', jar('iris', '1.0', '26.1.x'))];
  await assert.rejects(inst.replaceApply(b.id, 'sodium-1.jar', { kind: 'version', versionId: 'v-iris-1.jar' }), /badPlan/);
  await assert.rejects(inst.replaceApply(b.id, '../x.jar', plan), /badFile/); assert.deepStrictEqual(mods(b), snap);
  // ---- 7) бета-версия: в плане есть предупреждение, при установке — событие ----
  VERS['sodium-pid'] = [{ ...mkver('sodium-pid', 'sodium-b.jar', '4.0-beta', '2026-05-01', jar('sodium', '4.0', '26.1.x')), version_type: 'beta' }];
  const pb = await inst.replacePlan(b.id, 'sodium-1.jar'); assert(pb.unstable && pb.to.vtype === 'beta');
  const c = mk('C'); await inst.installProject(c.id, 'sodium-pid'); assert(events.some(e => e[0] === 'unstable' && e[1].vtype === 'beta' && e[1].title === 'Sodium'));
  assert.strictEqual(inst.meta(c.id)['mod/sodium-b.jar'].vtype, 'beta');
  console.log('modmgr: ok');
})().catch(e => { console.error(e); process.exit(1); });
