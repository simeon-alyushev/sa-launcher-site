'use strict';
// Vox Recovery Mode: ничего, что установил пользователь, не пропадает безвозвратно.
//  • Корзина модов: «удалить» мод = перенести в <сборка>/trash/<время>/ (с записью о проекте и версии). Восстановление — из окна «Восстановление».
//    Окончательно файлы стираются только командой «Очистить корзину» (с подтверждением) — сама лаунчер их не удаляет никогда.
//  • Точки восстановления: копия модов (жёсткими ссылками, почти без места) перед каждым изменением — установка, обновление, починка, замена — и вручную.
//    Из любой точки можно вернуться; перед возвратом автоматически делается ещё одна точка, так что и возврат отменяем.
//  • При удалении старых точек уникальные моды из них переезжают в trash/archive.
const fs = require('fs'), path = require('path');
const U = require('./util');
const bare = f => f.replace(/\.disabled$/, '');
const NAME = /^[A-Za-z0-9._\-]{1,120}$/;

module.exports = Instances => {
  const P = Instances.prototype;
  const trashRoot = (inst, id) => path.join(inst.path(id), 'trash');

  // ---- корзина ----
  // Переносит файл мода в корзину (не стирает). Возвращает true, если файл был. Запись meta (проект/версия) сохраняется рядом, чтобы при восстановлении мод остался «узнаваемым».
  P.trashFile = function (id, file, reason = 'removed') {
    const name = path.basename(String(file || '')); if (!name) return false;
    const src = path.join(this.contentDir(id, 'mod'), name); if (!U.exists(src)) return false;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'), dir = path.join(trashRoot(this, id), stamp);
    fs.mkdirSync(dir, { recursive: true }); let dest = path.join(dir, name); if (U.exists(dest)) dest = path.join(dir, Date.now() + '-' + name);
    fs.renameSync(src, dest);
    try { const m = this.meta(id)['mod/' + bare(name)] || null; fs.writeFileSync(dest + '.json', JSON.stringify({ file: name, time: Date.now(), reason, meta: m })); } catch (_) {}
    return true;
  };
  P.trashList = function (id) {
    const root = trashRoot(this, id), out = [];
    const walk = (dir, rel) => { let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) {} for (const e of es) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, rel + e.name + '/'); else if (/\.jar(\.disabled)?$/i.test(e.name)) { let st; try { st = fs.statSync(p); } catch (_) { continue; } let info = {}; try { info = JSON.parse(fs.readFileSync(p + '.json', 'utf8')); } catch (_) {} out.push({ id: rel + e.name, file: e.name.replace(/^\d{10,}-/, ''), size: st.size, time: info.time || st.mtimeMs, reason: info.reason || (rel.startsWith('archive/') ? 'archive' : ''), title: (info.meta && info.meta.title) || '', version: (info.meta && info.meta.version) || '' }); } } };
    walk(root, ''); return out.sort((a, b) => b.time - a.time);
  };
  const safeRel = (root, rel) => { const r = String(rel || ''); if (!r || r.includes('\0')) return null; const p = path.resolve(root, r); return p.startsWith(path.resolve(root) + path.sep) ? p : null; };
  P.trashRestore = async function (id, rel) {
    return this.withLock(id, async () => {
      const root = trashRoot(this, id), src = safeRel(root, rel); if (!src || !U.exists(src)) throw new Error('err:notFound');
      const dir = this.contentDir(id, 'mod'); fs.mkdirSync(dir, { recursive: true });
      let name = path.basename(src).replace(/^\d{10,}-/, ''), dest = path.join(dir, name);
      if (U.exists(dest)) { const ext = path.extname(name); dest = path.join(dir, path.basename(name, ext) + '.restored-' + Date.now() + ext); }   // на месте уже есть файл с таким именем — не затираем
      let info = {}; try { info = JSON.parse(fs.readFileSync(src + '.json', 'utf8')); } catch (_) {}
      fs.renameSync(src, dest); fs.rmSync(src + '.json', { force: true });
      if (info.meta) { const m = this.meta(id); m['mod/' + bare(path.basename(dest))] = info.meta; this.saveMeta(id, m); }
      try { let d = path.dirname(src); while (d !== path.resolve(root) && fs.readdirSync(d).length === 0) { fs.rmdirSync(d); d = path.dirname(d); } } catch (_) {}
      await this.content(id, 'mod').catch(() => {});
      return { ok: true, file: path.basename(dest) };
    });
  };
  // Единственное место, где моды стираются насовсем, — явная команда пользователя.
  P.trashEmpty = async function (id) {
    return this.withLock(id, async () => { const n = this.trashList(id).length; U.rmrf(trashRoot(this, id)); return { ok: true, removed: n }; });
  };

  // ---- точки восстановления ----
  const KINDS = { repair: 'repair', undo: 'undo', snap: 'manual', mods: 'update' };
  const sizeOf = d => { let n = 0; const w = p => { let es = []; try { es = fs.readdirSync(p, { withFileTypes: true }); } catch (_) {} for (const e of es) { const q = path.join(p, e.name); if (e.isDirectory()) w(q); else try { n += fs.statSync(q).size; } catch (_) {} } }; w(d); return n; };
  P.restorePoints = function (id) {
    const root = path.join(this.path(id), 'backups'), hist = this.repairHistory ? this.repairHistory(id) : [], out = []; let names = [];
    try { names = fs.readdirSync(root); } catch (_) {}
    for (const n of names) {
      const m = /^(repair|undo|snap|mods)-/.exec(n); if (!m) continue; const d = path.join(root, n); let st; try { st = fs.statSync(d); if (!st.isDirectory()) continue; } catch (_) { continue; }
      let info = {}; try { info = JSON.parse(fs.readFileSync(path.join(d, 'snapshot.json'), 'utf8')); } catch (_) {}
      const h = hist.find(x => x.backup && path.basename(x.backup) === n), src = U.exists(path.join(d, 'mods')) ? path.join(d, 'mods') : d;
      let mods = info.mods; if (mods == null) { try { mods = fs.readdirSync(src).filter(f => /\.jar(\.disabled)?$/i.test(f)).length; } catch (_) { mods = 0; } }
      out.push({ name: n, kind: KINDS[m[1]], time: info.time || h && h.time || st.mtimeMs, reason: info.reason || (h && h.notes && h.notes[0]) || '', label: info.label || '', mods, size: sizeOf(src), undone: !!(h && h.undone), fixed: h && h.fixed ? h.fixed.slice(0, 5).map(f => ({ title: f.title, action: f.action })) : [] });
    }
    return out.sort((a, b) => b.time - a.time);
  };
  P.createRestorePoint = async function (id, label) {
    return this.withLock(id, async () => { const md = this.contentDir(id, 'mod'); if (!U.exists(md) || !fs.readdirSync(md).some(f => /\.jar(\.disabled)?$/i.test(f))) throw new Error('err:nomods'); const bk = this._bk.makeBackup(this, id, 'snap-', { reason: 'manual', label: String(label || '').trim() }); if (!bk) throw new Error('err:nomods'); this._bk.pruneBackups(this, id); return { ok: true, name: path.basename(bk) }; });
  };
  // Перед любым изменением модов: точка восстановления, но не чаще раза в минуту на сборку (серия установок = одна точка). Ошибка снимка не мешает действию.
  P.autoSnapshot = function (id, reason) {
    try {
      const last = (this._snapAt || {})[id]; if (last && Date.now() - last < 60e3) return '';
      const dir = this.contentDir(id, 'mod'); if (!U.exists(dir) || !fs.readdirSync(dir).some(f => /\.jar(\.disabled)?$/i.test(f))) return '';
      const bk = this._bk.makeBackup(this, id, 'snap-', { reason }); this._bk.pruneBackups(this, id); return bk;
    } catch (_) { return ''; }
  };
  P.restorePoint = async function (id, name) {
    if (!NAME.test(String(name || '')) || !/^(repair|undo|snap|mods)-/.test(name)) throw new Error('err:badName');
    return this.withLock(id, async () => {
      if (this.running.has(id)) throw new Error('running');
      const root = path.resolve(this.path(id), 'backups'), bk = path.resolve(root, name);
      if (!bk.startsWith(root + path.sep) || !U.exists(bk)) throw new Error('err:notFound');
      const safe = this._bk.makeBackup(this, id, 'undo-', { reason: 'before-restore' });          // возврат тоже можно отменить
      try { this._bk.restoreMods(this, id, bk); } catch (e) { throw e; }
      this._bk.pushHist(this, id, { time: Date.now(), undo: true, of: 0, before: 0, after: 0, fixed: [], failed: [], rolledBack: false, backup: safe, notes: ['recovery', name] });
      this._bk.pruneBackups(this, id); await this.content(id, 'mod').catch(() => {});
      return { ok: true, restored: name, safety: path.basename(safe || '') };
    });
  };
  P.recoveryInfo = function (id) { const trash = this.trashList(id); return { points: this.restorePoints(id), trash, trashSize: trash.reduce((n, x) => n + x.size, 0) }; };
};
