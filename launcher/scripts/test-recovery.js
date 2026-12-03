// Vox Recovery Mode: корзина модов, точки восстановления, возврат, архив при очистке старых точек.   node scripts/test-recovery.js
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

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-')), inst = new Instances({ dataDir: tmp, store: { settings: {}, account: () => null }, emit() {} });
  const mk = name => { const i = inst.create({ name, mc: '26.1', loader: 'fabric' }); fs.mkdirSync(inst.contentDir(i.id, 'mod'), { recursive: true }); return i; };
  const dirOf = i => inst.contentDir(i.id, 'mod'), mods = i => fs.readdirSync(dirOf(i)).sort();
  const putf = (i, f, text, pid) => { fs.writeFileSync(path.join(dirOf(i), f), text); const m = inst.meta(i.id); m['mod/' + f.replace(/\.disabled$/, '')] = { size: text.length, sha1: 'h-' + f, looked: true, project_id: pid, title: pid ? 'Sodium' : undefined, version: pid ? '1.0' : undefined }; inst.saveMeta(i.id, m); };
  PROJ['s-pid'] = { slug: 'sodium', title: 'Sodium' };

  // ---- 1) «удалить» мод = в корзину; другие виды файлов — как раньше ----
  const a = mk('A'); putf(a, 'sodium.jar', 'SODIUM-BYTES', 's-pid'); putf(a, 'other.jar', 'OTHER');
  inst.removeFile(a.id, 'mod', 'sodium.jar'); assert.deepStrictEqual(mods(a), ['other.jar']);
  let tl = inst.trashList(a.id); assert.strictEqual(tl.length, 1); assert.deepStrictEqual([tl[0].file, tl[0].title, tl[0].version, tl[0].reason], ['sodium.jar', 'Sodium', '1.0', 'removed']);
  assert.strictEqual(fs.readFileSync(path.join(inst.path(a.id), 'trash', tl[0].id), 'utf8'), 'SODIUM-BYTES', 'содержимое сохранено');
  assert(!inst.meta(a.id)['mod/sodium.jar'], 'в списке модов его уже нет');
  fs.mkdirSync(inst.contentDir(a.id, 'resourcepack'), { recursive: true }); fs.writeFileSync(path.join(inst.contentDir(a.id, 'resourcepack'), 'p.zip'), 'x'); inst.removeFile(a.id, 'resourcepack', 'p.zip'); assert(!fs.existsSync(path.join(inst.contentDir(a.id, 'resourcepack'), 'p.zip')));
  // ---- 2) восстановление из корзины ----
  let r = await inst.trashRestore(a.id, tl[0].id); assert.strictEqual(r.file, 'sodium.jar'); assert.deepStrictEqual(mods(a), ['other.jar', 'sodium.jar']); assert.strictEqual(inst.meta(a.id)['mod/sodium.jar'].title, 'Sodium'); assert.strictEqual(inst.trashList(a.id).length, 0);
  // имя занято → не затираем
  inst.removeFile(a.id, 'mod', 'sodium.jar'); putf(a, 'sodium.jar', 'NEW'); tl = inst.trashList(a.id); r = await inst.trashRestore(a.id, tl[0].id);
  assert(/^sodium\.restored-\d+\.jar$/.test(r.file) && fs.readFileSync(path.join(dirOf(a), 'sodium.jar'), 'utf8') === 'NEW');
  for (const bad of ['../../etc/passwd', '/etc/passwd', '', 'nope.jar']) await assert.rejects(inst.trashRestore(a.id, bad), /notFound/);
  // ---- 3) стереть насовсем можно только явной командой ----
  inst.removeFile(a.id, 'mod', 'other.jar'); assert.strictEqual(inst.trashList(a.id).length, 1); r = await inst.trashEmpty(a.id); assert.strictEqual(r.removed, 1); assert.strictEqual(inst.trashList(a.id).length, 0);

  // ---- 4) точки восстановления: жёсткие ссылки, подпись, объединение серии действий ----
  const b = mk('B'); putf(b, 'x.jar', 'XXXX'); putf(b, 'y.jar', 'YYYY');
  let bk = inst.autoSnapshot(b.id, 'install'); assert(bk && /snap-/.test(bk)); const info = JSON.parse(fs.readFileSync(path.join(bk, 'snapshot.json'), 'utf8')); assert.deepStrictEqual([info.reason, info.mods], ['install', 2]);
  if (process.platform !== 'win32') assert(fs.statSync(path.join(bk, 'mods', 'x.jar')).nlink > 1, 'копия на жёстких ссылках — места почти не занимает');
  assert.strictEqual(inst.autoSnapshot(b.id, 'install'), '', 'вторая за минуту не создаётся');
  const e = mk('Empty'); assert.strictEqual(inst.autoSnapshot(e.id, 'install'), '', 'пустая сборка — снимать нечего');
  // замена файла через .part+rename (как делает U.download) не портит точку
  fs.writeFileSync(path.join(dirOf(b), 'x.jar.part'), 'NEWNEW'); fs.renameSync(path.join(dirOf(b), 'x.jar.part'), path.join(dirOf(b), 'x.jar')); assert.strictEqual(fs.readFileSync(path.join(bk, 'mods', 'x.jar'), 'utf8'), 'XXXX');
  // установка мода сама делает точку (проверяем вызов)
  const c = mk('C'); putf(c, 'keep.jar', 'K'); VERS['s-pid'] = [mkver('s-pid', 'sodium-1.jar', '1.0', '2026-01-01', jar('sodium', '1.0', '26.1.x'))]; MR.version = async id => Object.values(VERS).flat().find(v => v.id === id);
  let called = []; const orig = inst.autoSnapshot; inst.autoSnapshot = (id, why) => { called.push(why); return orig.call(inst, id, why); };
  await inst.installProject(c.id, 's-pid'); assert.deepStrictEqual(called, ['install']); assert(inst.restorePoints(c.id).some(p => p.kind === 'manual' && p.reason === 'install')); inst.autoSnapshot = orig;

  // ---- 5) список, ручная точка, возврат (и его отмена) ----
  const d = mk('D'); putf(d, 'one.jar', '1'); const man = await inst.createRestorePoint(d.id, 'до экспериментов');
  putf(d, 'two.jar', '2'); fs.rmSync(path.join(dirOf(d), 'one.jar'));
  let pts = inst.restorePoints(d.id); assert.deepStrictEqual([pts[0].kind, pts[0].label, pts[0].mods], ['manual', 'до экспериментов', 1]);
  const rr = await inst.restorePoint(d.id, man.name); assert.deepStrictEqual(mods(d), ['one.jar']); assert(rr.safety && /^undo-/.test(rr.safety));
  assert.deepStrictEqual(inst.repairHistory(d.id)[0].notes.slice(0, 1), ['recovery']);
  await inst.restorePoint(d.id, rr.safety); assert.deepStrictEqual(mods(d), ['two.jar'], 'возврат можно отменить: вернулось состояние до него');
  for (const bad of ['../x', 'evil', '/abs', 'snap-../../x', 'snap-nonexist']) await assert.rejects(inst.restorePoint(d.id, bad), /badName|notFound/);
  inst.running.set(d.id, {}); await assert.rejects(inst.restorePoint(d.id, man.name), /busy|running/); inst.running.delete(d.id);
  await assert.rejects(inst.createRestorePoint(e.id, 'x'), /nomods/);
  // ---- 6) старый формат: backups/mods-<версия>-<время> (jar лежат прямо в папке) ----
  const lg = path.join(inst.path(d.id), 'backups', 'mods-26.1-1700000000000'); fs.mkdirSync(lg, { recursive: true }); fs.writeFileSync(path.join(lg, 'legacy.jar'), 'L');
  assert(inst.restorePoints(d.id).some(p => p.name === path.basename(lg) && p.kind === 'update' && p.mods === 1)); await inst.restorePoint(d.id, path.basename(lg)); assert.deepStrictEqual(mods(d), ['legacy.jar']);

  // ---- 7) при чистке старых точек моды не пропадают: уникальные уходят в trash/archive ----
  const f = mk('F'); const bdir = path.join(inst.path(f.id), 'backups'); fs.mkdirSync(bdir, { recursive: true }); putf(f, 'current.jar', 'CUR');
  for (let n = 0; n < 25; n++) { const md = path.join(bdir, `snap-2020-01-${String(n + 10).padStart(2, '0')}T00-00-00-000Z`, 'mods'); fs.mkdirSync(md, { recursive: true }); fs.writeFileSync(path.join(md, `u${n}.jar`), 'U' + n); fs.writeFileSync(path.join(md, 'common.jar'), 'COMMON'); }
  fs.writeFileSync(path.join(dirOf(f), 'common.jar'), 'COMMON');
  inst._bk.pruneBackups(inst, f.id); const left = fs.readdirSync(bdir).filter(n => /^snap-/.test(n)); assert.strictEqual(left.length, 20);
  const arch = fs.readdirSync(path.join(inst.path(f.id), 'trash', 'archive')).sort(); assert.deepStrictEqual(arch, ['u0.jar', 'u1.jar', 'u2.jar', 'u3.jar', 'u4.jar'], 'jar из удалённых точек сохранены; общий common.jar не дублируется');
  assert(inst.trashList(f.id).some(x => x.file === 'u3.jar' && x.reason === 'archive'));
  console.log('recovery: ok');
})().catch(e => { console.error(e); process.exit(1); });
