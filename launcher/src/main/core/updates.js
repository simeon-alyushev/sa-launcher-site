'use strict';
// Vox Update Center: одно место, где видно все доступные обновления (сам лаунчер, моды во всех сборках, новая версия игры) и откуда их можно поставить безопасно.
// Безопасное обновление модов (applyModUpdates):
//   • по умолчанию ставятся только релизы; бета/альфа — только если пользователь явно разрешил (allowUnstable);
//   • каждая новая версия скачивается и проверяется по своему jar (подходит ли к игре/загрузчику/Java) ДО замены; негодная пропускается, старая остаётся;
//   • перед началом — копия модов; после — повторная проверка сборки: если обновление создало НОВЫЕ проблемы (например, мод стал требовать то, чего нет), всё откатывается;
//   • старые файлы не удаляются, а переносятся в <сборка>/replaced/<время>/; запись попадает в историю «Починка и диагностика» (можно отменить).
const fs = require('fs'), path = require('path');
const U = require('./util'), MR = require('./modrinth'), Compat = require('./compat'), Resolver = require('./resolver'), mc = require('./mc');
const modLoaders = l => l === 'quilt' ? ['quilt', 'fabric'] : [l];
const majorOf = v => { const m = /\d+/.exec(String(v || '')); return m ? +m[0] : null; };
const sigs = (inst, id) => { const i = inst.read(id); return new Set(Compat.scan(inst.contentDir(id, 'mod'), i.mc, i.loader, Resolver.ctxOf(i, inst.javaMajor(id))).problems.map(p => `${p.type}|${p.id}|${p.by || ''}`)); };

module.exports = Instances => {
  const P = Instances.prototype;

  // Список доступных обновлений модов одной сборки (без изменений). Версия игры не меняется.
  P.modUpdatesDetailed = async function (id) {
    const i = this.read(id); if (!i.loader || i.loader === 'vanilla') return [];
    const rows = await this.hashes(id), meta = this.meta(id);
    const mods = rows.filter(m => { const x = meta['mod/' + m.file]; return x && x.project_id && !String(x.project_id).startsWith('cf:') && x.version_id; });
    if (!mods.length) return [];
    const res = await MR.updateHashes(mods.map(m => m.sha1), modLoaders(i.loader), [i.mc]);
    return mods.filter(m => { const v = res[m.sha1]; return v && v.id !== meta['mod/' + m.file].version_id; }).map(m => {
      const v = res[m.sha1], x = meta['mod/' + m.file], vtype = v.version_type || 'release';
      const a = majorOf(x.version), b = majorOf(v.version_number);
      return { file: m.file, title: m.title, icon: m.icon, from: x.version || '', to: v.version_number, versionId: v.id, vtype, stable: vtype === 'release', major: a != null && b != null && a !== b, date: v.date_published || '' };
    });
  };

  // Обзор по всем сборкам. Ошибка одной сборки (например, нет сети) не мешает остальным: она попадает в её строку.
  P.updatesReport = async function () {
    const list = this.list(), out = []; let latest = '';
    try { const rel = (await mc.manifest()).versions.filter(v => v.type === 'release'); latest = rel[0] ? rel[0].id : ''; this._rel = rel.map(v => v.id); } catch (_) { this._rel = null; }
    await U.pool(list, 3, async i => {
      const row = { id: i.id, name: i.name, mc: i.mc, loader: i.loader, running: this.running.has(i.id), updates: [], error: '', newGame: '' };
      try { row.updates = await this.modUpdatesDetailed(i.id); } catch (e) { row.error = String((e && e.message) || e).replace(/^Error: /, '').slice(0, 160) || 'error'; }
      if (this._rel) { const a = this._rel.indexOf(i.mc); if (a > 0) row.newGame = this._rel[0]; }   // есть более новый релиз игры (само не обновляется — тут только подсказка)
      out.push(row);
    });
    const order = Object.fromEntries(list.map((i, k) => [i.id, k])); out.sort((a, b) => order[a.id] - order[b.id]);
    return { time: Date.now(), latestGame: latest, instances: out };
  };

  P.applyModUpdates = async function (id, files, { allowUnstable = false } = {}) {
    return this.withLock(id, async () => {
      if (this.running.has(id)) throw new Error('running');
      const i = this.read(id), all = await this.modUpdatesDetailed(id);
      const list = all.filter(u => (!files || files.includes(u.file)) && (u.stable || allowUnstable));
      const held = all.filter(u => (!files || files.includes(u.file)) && !u.stable && !allowUnstable).map(u => ({ file: u.file, title: u.title, reason: 'unstable' }));
      if (!list.length) return { updated: [], skipped: held, rolledBack: false, newProblems: [] };
      const B = this._bk, ctx = Resolver.ctxOf(i, this.javaMajor(id)), dir = this.contentDir(id, 'mod'), before = sigs(this, id), bk = B.makeBackup(this, id, 'repair-');
      const done = [], skipped = [...held], created = [];
      const task = 'updmods:' + id; this.emit('progress', { task, label: i.name, pct: 0.02 });
      try {
        const meta = this.meta(id); let n = 0;
        for (const u of list) {
          const v = await MR.version(u.versionId), f = MR.primaryFile(v), name = path.basename(f.filename), dest = path.join(dir, name), existed = U.exists(dest);
          const keep = dest + '.upd-old'; if (existed) fs.copyFileSync(dest, keep);                                                  // файл с тем же именем: держим прежнее содержимое, пока не проверим новое
          await U.download(f.url, dest, { sha1: f.hashes.sha1, size: f.size }); if (!existed) created.push(dest);
          if (!Resolver.verifyJar(dest, ctx).ok) { if (existed) fs.renameSync(keep, dest); else { fs.rmSync(dest, { force: true }); created.pop(); } skipped.push({ file: u.file, title: u.title, reason: 'incompat' }); continue; }   // не подошла — старая остаётся
          if (existed) fs.rmSync(keep, { force: true });
          if (name !== u.file) this.trashFile(id, u.file, 'replaced');                                                                              // старый файл не удаляем: он уходит в корзину
          const old = meta['mod/' + u.file] || {}; delete meta['mod/' + u.file];
          meta['mod/' + name] = { size: f.size, sha1: f.hashes.sha1, looked: true, project_id: v.project_id, slug: old.slug, version_id: v.id, title: u.title, icon: u.icon, version: v.version_number, vtype: v.version_type || 'release' };
          done.push(u); this.emit('progress', { task, label: `${i.name} · ${u.title}`, pct: ++n / list.length * 0.9 });
        }
        this.saveMeta(id, meta);
      } catch (e) { try { B.restoreMods(this, id, bk); } catch (_) {} this.done(task); throw e; }
      // повторная проверка: обновление не должно создавать новые проблемы
      const fresh = [...sigs(this, id)].filter(s => !before.has(s));
      if (fresh.length) { B.restoreMods(this, id, bk); this.done(task); await this.content(id, 'mod').catch(() => {}); return { updated: [], skipped, rolledBack: true, newProblems: fresh.slice(0, 10) }; }
      const time = Date.now();
      if (done.length) B.pushHist(this, id, { time, before: 0, after: 0, fixed: done.map(u => ({ type: 'update', id: u.file, title: u.title, action: 'updated', to: u.to })), failed: [], rolledBack: false, backup: bk, notes: ['updatecenter'] });
      B.pruneBackups(this, id);
      await this.content(id, 'mod').catch(() => {}); this.done(task);
      return { updated: done.map(u => ({ file: u.file, title: u.title, from: u.from, to: u.to })), skipped, rolledBack: false, newProblems: [], time };
    });
  };
};
