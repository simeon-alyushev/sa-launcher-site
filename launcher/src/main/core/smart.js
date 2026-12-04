'use strict';
// Умный ремонт и подбор модов под версию Minecraft. Подключается к классу Instances (см. конец instances.js).
//   smartRepair   — сверяет файлы модов с версией игры и чинит несовместимые: обновляет до подходящей версии,
//                   ищет замену, подтягивает недостающие зависимости, а если ничего нет — отключает (игра запустится).
//   optimizeStack — набор оптимизации под версию: Sodium+Iris, а где их нет (старые версии) — запасные моды и OptiFine.
//   ensureSkinLoader — CustomSkinLoader: показывает скины и плащи Ely.by (и Mojang) у других игроков.
//   preflight     — быстрая проверка перед запуском игры.
const fs = require('fs');
const path = require('path');
const U = require('./util');
const MR = require('./modrinth');
const Compat = require('./compat');
const Resolver = require('./resolver');
const B = require('./boost');

const modLoaders = l => l === 'quilt' ? ['quilt', 'fabric'] : [l];
// id зависимости в файле мода ≠ slug на Modrinth
const DEP_ALIAS = { fabric: 'fabric-api', 'fabric-api': 'fabric-api', modmenu: 'modmenu', 'cloth-config': 'cloth-config', 'cloth-config2': 'cloth-config', architectury: 'architectury-api', fabric_language_kotlin: 'fabric-language-kotlin' };
// Моды-конфликтники OptiFine (он заменяет их всех)
const OF_CONFLICT = ['sodium', 'sodium-extra', 'iris', 'indium', 'reeses-sodium-options', 'sodium-options', 'immediatelyfast', 'embeddium', 'rubidium', 'oculus', 'canvas', 'vulkanmod', 'nvidium', 'optifine-compat'];
// Запасные моды оптимизации для версий, где нет свежих Sodium/Lithium и др. (пробуются по очереди, недоступные пропускаются)
const OLD_ALT = ['starlight', 'phosphor', 'lazydfu', 'smoothboot', 'krypton', 'ferrite-core', 'lithium', 'dynamic-fps'];
// То, за что многие любят OptiFine, но отдельными модами (ставятся в сборки Vox, если OptiFine не нужен)
const PARITY = ['dynamic-fps', 'continuity', 'lambdynamiclights', 'cull-leaves'];

module.exports = Instances => {
  const P = Instances.prototype;
  const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
  const projSlugs = (inst, id) => new Set(Object.values(inst.meta(id)).map(m => m.slug).filter(Boolean));
  const projIds = (inst, id) => new Set(Object.values(inst.meta(id)).map(m => m.project_id).filter(Boolean));

  // ---------- замена мода, который не подходит под версию игры ----------
  P.findReplacement = async function (id, { pid, title, mc, loader }) {
    const have = projIds(this, id);
    // 1) если мод из «Сборок Vox» — берём запросы «по смыслу» из сборки
    const proj = pid ? await MR.project(pid).catch(() => null) : null;
    const items = require('./builds').BUILDS.flatMap(b => b.mods);
    const item = items.find(x => (proj && (x.s || []).includes(proj.slug)) || Instances.similar(x.n, { title: title || '', slug: proj ? proj.slug : '' }));
    if (item) { const a = await this.resolveAlt(item, 'mod', mc, loader, have, new Set()); if (a) return a; }
    // 2) общий поиск: по описанию проекта среди совместимых с нашей версией; нужна общая категория и заметная популярность
    if (proj) {
      const cats = new Set([...(proj.categories || []), ...(proj.additional_categories || [])].filter(c => !['fabric', 'forge', 'neoforge', 'quilt'].includes(c)));
      for (const query of [String(proj.description || '').slice(0, 90), proj.title].filter(Boolean)) {
        const r = await MR.search({ query, type: 'mod', loader, version: mc, limit: 10 }).catch(() => null);
        const h = r && r.hits.find(x => x.id !== pid && !have.has(x.id) && x.downloads >= 20000 && (!cats.size || (x.categories || []).some(c => cats.has(c))) && !Instances.similar(proj.title, { title: x.title, slug: x.slug }));
        if (h) return { id: h.id, title: h.title };
      }
    }
    return null;
  };
  P.replaceMod = async function (id, file, o = {}) {
    const i = this.read(id), meta = this.meta(id), m = meta['mod/' + file.replace(/\.disabled$/, '')] || {};
    const title = m.title || file.replace(/\.jar$/i, '');
    const dir = this.contentDir(id, 'mod');
    const off = f => { try { if (U.exists(path.join(dir, f))) this.disableFile(id, f); } catch (_) {} };
    // 1) тот же мод, но версия под нашу игру
    if (m.project_id) {
      try {
        await this.installProject(id, m.project_id);                         // перебирает версии и проверяет каждую по её jar
        const now = this.meta(id); const keep = Object.entries(now).filter(([k, x]) => x.project_id === m.project_id).map(([k]) => k.split('/')[1]);
        if (!keep.includes(file)) off(file);
        return { action: 'updated', title };
      } catch (_) { /* подходящей версии нет — ищем замену */ }
    }
    // 2) похожий мод
    const alt = await this.findReplacement(id, { pid: m.project_id, title, mc: i.mc, loader: i.loader }).catch(() => null);
    if (alt) { try { await this.installProject(id, alt.id); off(file); return { action: 'replaced', title, to: alt.title }; } catch (_) {} }
    // 3) замены нет — отключаем, чтобы игра запустилась
    if (o.allowDisable !== false) off(file); return { action: 'disabled', title };
  };
  // Подбирает у проекта другую версию, которая подходит под условие accept (например, версия зависимости в нужном диапазоне).
  // Каждая версия скачивается, проверяется по своему jar; не подошла — удаляется, берётся следующая. Возвращает { file, version } или null.
  P.retarget = async function (id, pid, accept, curVersionId) {
    const i = this.read(id), ctx = Resolver.ctxOf(i, this.javaMajor(id)), dir = this.contentDir(id, 'mod');
    const p = await MR.project(pid).catch(() => null); if (!p) return null;
    const list = Resolver.rank(await MR.versions(pid, { loaders: modLoaders(i.loader), game_versions: [i.mc] }).catch(() => []));
    for (const v of list.slice(0, 10)) {
      if (v.id === curVersionId) continue;
      const f = MR.primaryFile(v), dest = path.join(dir, f.filename), existed = U.exists(dest);
      try { await U.download(f.url, dest, { sha1: f.hashes.sha1, size: f.size }); } catch (_) { continue; }
      const r = Resolver.verifyJar(dest, ctx);
      if (r.ok && accept(dest, r.mod || {}, v)) {
        const meta = this.meta(id); meta['mod/' + f.filename] = { size: f.size, sha1: f.hashes.sha1, looked: true, project_id: p.id, slug: p.slug, version_id: v.id, title: p.title, icon: p.icon_url, version: v.version_number }; this.saveMeta(id, meta);
        return { file: f.filename, version: v };
      }
      if (!existed) fs.rmSync(dest, { force: true });
    }
    return null;
  };
  // Недостающая зависимость: ищем проект по id мода, ставим версию под нашу игру
  P.resolveDep = async function (id, dep) {
    const i = this.read(id), slug = DEP_ALIAS[dep] || (/^fabric-.+-v\d+$/.test(dep) || /^fabric-(api|resource|lifecycle|networking|command)/.test(dep) ? 'fabric-api' : dep);
    let p = await MR.project(slug).catch(() => null);
    if (!p || p.project_type !== 'mod') {
      const r = await MR.search({ query: dep.replace(/[-_]+/g, ' '), type: 'mod', loader: i.loader, version: i.mc, limit: 6 }).catch(() => null);
      const h = r && r.hits.find(x => Instances.similar(dep.replace(/[-_]+/g, ' '), { title: x.title, slug: x.slug }));
      p = h ? await MR.project(h.id).catch(() => null) : null;
    }
    if (!p) return null;
    const list = await MR.versions(p.id, { loaders: modLoaders(i.loader), game_versions: [i.mc] }).catch(() => []);
    if (!list.length) return null;
    await this.installProject(id, p.id);
    return { title: p.title };
  };

  // Есть ли связь с Modrinth. Без неё замены и обновления искать нельзя, а отключать моды «на всякий случай» не нужно.
  P.online = async function () { return (await withTimeout(U.fetchJSON('https://api.modrinth.com/v2/').then(() => true, () => false), 6000)) === true; };

  // ---------- главная функция: проверить и починить моды сборки (движок — repair.js) ----------
  // o.extra — проблемы, названные в логе вылета (см. crash.js); o.maxDisable — предел отключений за один запуск
  P.smartRepair = async function (id, o = {}) { const r = await require('./repair').run(this, id, o); return { fixed: r.fixed, failed: r.failed, disabled: r.disabled, aborted: r.aborted }; };
  // Что будет затронуто, без изменений на диске
  P.repairPlan = function (id, extra) { return require('./repair').plan(this, id, extra || []); };

  // ---------- полный цикл починки одной сборки ----------
  // 1) диагностика  2) копия папки mods  3) исправление  4) повторная проверка  5) если стало хуже — откат из копии и сохранение отчёта о вылете
  // Чтобы две операции не писали в одну сборку одновременно, на время работы сборка блокируется.
  P.withLock = async function (id, fn) {
    this._locks = this._locks || new Set();
    if (this._locks.has(id) || this.running.has(id)) throw new Error('busy');
    this._locks.add(id); try { return await fn(); } finally { this._locks.delete(id); }
  };
  const histFile = (inst, id) => path.join(inst.path(id), 'repair-history.json');
  P.repairHistory = function (id) { try { return JSON.parse(fs.readFileSync(histFile(this, id), 'utf8')); } catch (_) { return []; } };
  const pushHist = (inst, id, rec) => { const h = inst.repairHistory(id); h.unshift(rec); fs.writeFileSync(histFile(inst, id), JSON.stringify(h.slice(0, 30), null, 1)); };
  const scanOf = (inst, id) => { const i = inst.read(id); return Compat.scan(inst.contentDir(id, 'mod'), i.mc, i.loader, Resolver.ctxOf(i, inst.javaMajor(id))).problems; };

  // Восстановление папки модов из копии. Копируем во временную папку и только потом меняем местами: если копирование оборвётся
  // (нет места, сбой диска), текущие моды остаются нетронутыми.
  const restoreMods = (inst, id, bk) => {
    const dir = inst.contentDir(id, 'mod'), src = U.exists(path.join(bk, 'mods')) ? path.join(bk, 'mods') : (/^mods-/.test(path.basename(bk)) ? bk : path.join(bk, 'mods')), tmp = dir + '.restore', old = dir + '.replaced';
    if (!U.exists(src)) throw new Error('nobackup');
    U.rmrf(tmp); U.rmrf(old);
    fs.cpSync(src, tmp, { recursive: true });
    if (U.exists(dir)) fs.renameSync(dir, old);
    fs.renameSync(tmp, dir); U.rmrf(old);
    const mf = path.join(bk, 'content.json'); if (U.exists(mf)) fs.copyFileSync(mf, path.join(inst.path(id), 'content.json'));
  };
  // Копия — жёсткими ссылками (почти не занимает места и делается мгновенно; jar-файлы никогда не меняются «на месте»: загрузка идёт через .part + rename).
  // Если ссылки невозможны (другой диск, FAT/exFAT) — обычное копирование.
  const cloneTree = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      const a = path.join(src, e.name), b = path.join(dst, e.name);
      if (e.isDirectory()) cloneTree(a, b); else { try { fs.linkSync(a, b); } catch (_) { fs.copyFileSync(a, b); } }
    }
  };
  const countJars = d => { try { return fs.readdirSync(d).filter(f => /\.jar(\.disabled)?$/i.test(f)).length; } catch (_) { return 0; } };
  const makeBackup = (inst, id, prefix, info = {}) => {
    const dir = inst.contentDir(id, 'mod'); if (!U.exists(dir)) return '';
    const bk = path.join(inst.path(id), 'backups', prefix + new Date().toISOString().replace(/[:.]/g, '-'));
    fs.mkdirSync(path.dirname(bk), { recursive: true }); cloneTree(dir, path.join(bk, 'mods'));
    const mf = path.join(inst.path(id), 'content.json'); if (U.exists(mf)) fs.copyFileSync(mf, path.join(bk, 'content.json'));
    try { fs.writeFileSync(path.join(bk, 'snapshot.json'), JSON.stringify({ time: Date.now(), reason: String(info.reason || ''), label: String(info.label || '').slice(0, 60), mods: countJars(path.join(bk, 'mods')) })); } catch (_) {}
    (inst._snapAt || (inst._snapAt = {}))[id] = Date.now();
    return bk;
  };
  // Копии починок не должны копиться бесконечно: оставляем последние KEEP_BACKUPS (отчёты о вылетах лежат внутри копий и уходят вместе с ними)
  // Точки восстановления не копятся бесконечно: остаются последние KEEP_BACKUPS. Но моды не пропадают насовсем: прежде чем убрать старую точку,
  // все её jar, которых больше нигде нет (ни в текущих модах, ни в корзине, ни в оставшихся точках), переносятся в корзину (trash/archive).
  const KEEP_BACKUPS = 20, POINT = /^(repair|undo|snap)-/;
  const keyOf = (name, size) => name.replace(/\.disabled$/, '') + '|' + size;
  const jarKeys = d => { const out = new Set(); try { for (const f of fs.readdirSync(d)) if (/\.jar(\.disabled)?$/i.test(f)) { try { out.add(keyOf(f, fs.statSync(path.join(d, f)).size)); } catch (_) {} } } catch (_) {} return out; };
  const pruneBackups = (inst, id) => {
    const root = path.join(inst.path(id), 'backups');
    try {
      const all = fs.readdirSync(root).filter(n => POINT.test(n)).sort(), old = all.slice(0, -KEEP_BACKUPS), kept = all.slice(-KEEP_BACKUPS); if (!old.length) return;
      const have = jarKeys(inst.contentDir(id, 'mod'));
      for (const n of kept) for (const k of jarKeys(path.join(root, n, 'mods'))) have.add(k);
      const tr = path.join(inst.path(id), 'trash');
      try { for (const n of fs.readdirSync(tr)) { const d = path.join(tr, n); if (fs.statSync(d).isDirectory()) for (const k of jarKeys(d)) have.add(k); } } catch (_) {}
      for (const n of old) {
        const md = path.join(root, n, 'mods');
        try { for (const f of fs.readdirSync(md)) if (/\.jar(\.disabled)?$/i.test(f)) { const k = keyOf(f, fs.statSync(path.join(md, f)).size); if (have.has(k)) continue; have.add(k); const ar = path.join(tr, 'archive'); fs.mkdirSync(ar, { recursive: true }); let dest = path.join(ar, f.replace(/\.disabled$/, '')); if (U.exists(dest)) dest = path.join(ar, Date.now() + '-' + path.basename(dest)); try { fs.linkSync(path.join(md, f), dest); } catch (_) { fs.copyFileSync(path.join(md, f), dest); } } } catch (_) {}
        U.rmrf(path.join(root, n));
      }
    } catch (_) {}
  };


  const brief = p => ({ type: p.type, id: p.id, name: p.name, need: p.need });
  const listing = (inst, id) => { const d = inst.contentDir(id, 'mod'); try { return fs.readdirSync(d).sort().map(f => f + '|' + fs.statSync(path.join(d, f)).size).join('\n'); } catch (_) { return ''; } };
  // Итог одним словом: clean — чинить было нечего; repaired — всё исправлено; partial — часть проблем осталась (см. failed/after);
  // unchanged — ничего исправить не удалось (например, нет сети); rolledback — стало бы хуже или починка остановлена, всё возвращено как было.
  P.repairInstance = async function (id, o = {}) {
    return this.withLock(id, async () => {
      const i = this.read(id), report = { id, name: i.name, time: Date.now(), before: [], after: [], fixed: [], failed: [], rolledBack: false, backup: '', crashReport: '', gameFiles: 'ok', notes: [], verdict: 'clean', disabled: 0, aborted: '' };
      if (i.loader === 'vanilla') { report.notes.push('vanilla'); return report; }
      // 1) диагностика: файлы игры (библиотеки, версия, загрузчик) и моды
      if (!o.skipPrepare) try { await this.prepare(id); } catch (e) { report.gameFiles = e.message; report.notes.push('gamefiles: ' + e.message); }
      await this.content(id, 'mod').catch(() => {});
      report.before = scanOf(this, id).map(brief);
      const extra = o.extra || [];
      // чистая сборка: ничего не копируем и не меняем
      if (!report.before.length && !extra.length && !o.force) { report.notes.push('clean'); pushHist(this, id, summarize(report)); return report; }
      // 2) резервная копия модов и списка (для отката и для «Отменить»)
      report.backup = makeBackup(this, id, 'repair-'); const listBefore = listing(this, id);
      // 3) исправление
      const r = await this.smartRepair(id, { extra }).catch(e => ({ fixed: [], failed: [{ type: 'repair', id: 'repair', error: e.message }], disabled: 0, aborted: '' }));
      report.fixed = r.fixed; report.failed = r.failed; report.disabled = r.disabled || 0; report.aborted = r.aborted || '';
      // 4) повторная проверка
      await this.content(id, 'mod').catch(() => {});
      report.after = scanOf(this, id).map(brief);
      // 5) стало хуже или починка остановлена предохранителем — возвращаем всё, как было
      const changed = listing(this, id) !== listBefore, worse = report.after.length > report.before.length || !!report.aborted;
      if (worse && changed) {
        if (report.backup) { try { restoreMods(this, id, report.backup); } catch (e) { report.notes.push('restore: ' + e.message); } }
        report.rolledBack = true;
        const cr = path.join(this.game(id), 'crash-reports');
        try { const f = fs.readdirSync(cr).filter(n => /\.txt$/.test(n)).sort().pop(); if (f) { fs.copyFileSync(path.join(cr, f), path.join(report.backup || this.path(id), f)); report.crashReport = path.join(report.backup || this.path(id), f); } } catch (_) {}
      } else if (!changed && report.backup) {
        // ничего не изменилось — копия не нужна
        try { U.rmrf(report.backup); } catch (_) {} report.backup = '';
      }
      report.verdict = report.rolledBack ? 'rolledback' : !changed ? (report.failed.length || report.after.length ? 'unchanged' : 'clean') : !report.after.length ? 'repaired' : 'partial';
      pushHist(this, id, summarize(report)); pruneBackups(this, id);
      return report;
    });
  };
  // Отмена починки: возвращает моды в состояние до неё. Принимает время записи из истории, а не путь (путь из окна интерфейса не доверяем).
  // Перед отменой текущее состояние тоже сохраняется, чтобы саму отмену можно было отменить.
  P.undoRepair = async function (id, time) {
    return this.withLock(id, async () => {
      const hist = this.repairHistory(id), rec = hist.find(h => h.time === Number(time) && h.backup && !h.undone && !h.undo);
      const root = path.resolve(this.path(id), 'backups'), bk = rec ? path.resolve(rec.backup) : '';
      if (!rec || !bk.startsWith(root + path.sep) || !/^repair-/.test(path.basename(bk)) || !U.exists(path.join(bk, 'mods'))) throw new Error('nobackup');
      const safe = makeBackup(this, id, 'undo-');
      restoreMods(this, id, bk);
      rec.undone = true;
      hist.unshift({ time: Date.now(), undo: true, of: rec.time, before: 0, after: 0, fixed: [], failed: [], rolledBack: false, backup: safe, notes: [] });
      fs.writeFileSync(histFile(this, id), JSON.stringify(hist.slice(0, 30), null, 1));
      pruneBackups(this, id); await this.content(id, 'mod').catch(() => {});
      return { ok: true, restored: rec.time };
    });
  };
  // Компактная запись для истории
  const summarize = r => ({ time: r.time, before: r.before.length, after: r.after.length, fixed: r.fixed.map(x => ({ type: x.type, id: x.id, title: x.title, action: x.action, to: x.to, why: x.why })), failed: r.failed.map(x => ({ type: x.type, id: x.id, error: x.error })), rolledBack: r.rolledBack, backup: r.backup, notes: r.notes, verdict: r.verdict });

  // Починить все сборки по очереди (не запуская игру); у каждой свой отчёт и своя копия
  P.repairAll = async function (onProgress) {
    const out = []; const list = this.list();
    for (let n = 0; n < list.length; n++) {
      const i = list[n]; if (onProgress) onProgress({ index: n, total: list.length, name: i.name });
      try { out.push(await this.repairInstance(i.id)); }
      catch (e) { out.push({ id: i.id, name: i.name, time: Date.now(), before: [], after: [], fixed: [], failed: [{ type: 'repair', id: 'repair', error: e.message }], rolledBack: false, notes: [e.message === 'busy' ? 'busy' : 'error'] }); }
    }
    return out;
  };
  // Быстрая проверка всех сборок без изменений: статус для индикатора (ok / warn / bad / loader / busy)
  P.checkAll = function () {
    return this.list().map(i => {
      if (i.loader === 'vanilla') return { id: i.id, name: i.name, status: 'ok', problems: [] };
      try { const r = this.inspect(i.id); const exactJava = this.javaMajor(i.id) != null, bad = r.problems.some(p => ['wrongmc', 'conflict', 'loaderver'].includes(p.type) || (p.type === 'javaver' && exactJava)); return { id: i.id, name: i.name, status: !r.problems.length ? 'ok' : bad ? 'bad' : 'warn', problems: r.problems.map(p => ({ type: p.type, id: p.id, name: p.name })) }; }
      catch (e) { return { id: i.id, name: i.name, status: 'bad', problems: [], error: e.message }; }
    });
  };


  // ---------- проверка запуском: «починено» только если игра правда запустилась ----------
  // Игра запускается по-настоящему. Успех — дошла до главного меню (в логе «Sound engine started» и т. п.) и ещё несколько секунд жива,
  // либо просто прожила okAliveMs без вылета (старые версии не пишут маркеров). Вылет раньше — неуспех, причина берётся из лога.
  const MENU = /Sound engine started|OpenAL initialized|Created: \d+x\d+x\d+ minecraft:textures\/atlas|Narrator library for x64 successfully loaded/;
  P.launchProbe = function (id, o = {}) {
    const settle = o.settleMs != null ? o.settleMs : 6000, alive = o.aliveMs != null ? o.aliveMs : 75000;
    return new Promise(resolve => {
      let done = false, t1 = null, t2 = null;
      const finish = r => { if (done) return; done = true; clearTimeout(t1); clearTimeout(t2); resolve(r); };
      const kill = () => { try { this.stop(id); } catch (_) {} };
      const probe = {
        onLine: l => { if (!t1 && MENU.test(l)) t1 = setTimeout(() => { kill(); finish({ ok: true, why: 'menu' }); }, settle); },
        onExit: (code, text) => finish(t1 && code === 0 ? { ok: true, why: 'menu' } : { ok: false, code, text })
      };
      t2 = setTimeout(() => { kill(); finish({ ok: true, why: 'alive' }); }, alive);
      Promise.resolve(this.play(id, undefined, { force: true, noPreflight: true, probe })).then(r => {
        if (r && r.blocked) finish({ ok: false, error: 'blocked' });
        else if (r === undefined && !this.running.has(id)) finish({ ok: false, error: 'busy' });
      }).catch(e => finish({ ok: false, error: e.message || 'error' }));
    });
  };
  const waitStopped = async (inst, id) => { for (let n = 0; n < 60 && inst.running.has(id); n++) await U.sleep(250); };
  const Crash = require('./crash');
  // Починить и проверить запуском. Если игра так и не запустилась — всё возвращается как было и показывается причина.
  P.repairVerified = async function (id, o = {}) {
    const step = (key, round) => { try { o.onStep && o.onStep({ key, round }); } catch (_) {} };
    if (this.running.has(id)) throw new Error('busy');
    const probe = o.probe || (x => this.launchProbe(x, o));
    const pre = this._bk.makeBackup(this, id, 'repair-', { reason: 'verify' });
    step('repair', 0);
    const report = await this.repairInstance(id, { skipPrepare: o.skipPrepare });
    report.launches = []; report.cause = [];
    const rounds = o.rounds || 3; let last = null;
    for (let round = 1; round <= rounds; round++) {
      step('launch', round);
      const p = await probe(id); await waitStopped(this, id);
      report.launches.push({ round, ok: !!p.ok, why: p.why || '', error: p.error || '', code: p.code });
      if (p.ok) { report.verdict = 'verified'; if (!report.rolledBack && pre && !report.backup && !report.fixed.length) U.rmrf(pre); return report; }
      if (p.error) { report.verdict = 'launchError'; report.launchError = p.error; return report; }       // проверить не удалось (нет аккаунта и т. п.) — починка остаётся как есть
      last = Crash.analyze(p.text || ''); report.cause = last.map(x => ({ type: x.type, id: x.id, by: x.by }));
      if (round === rounds || !last.some(x => x.type !== 'suspect' || !x.weak)) break;
      step('fix', round);
      const fx = await this.fixProblems(id, last);
      report.fixed.push(...fx.fixed); report.failed.push(...fx.failed);
      if (!fx.fixed.length) break;                                                                        // исправить нечем — вторая попытка бессмысленна
    }
    // игра не запустилась: возвращаем моды, какими они были до починки
    if (pre) { try { this._bk.restoreMods(this, id, pre); report.rolledBack = true; await this.content(id, 'mod').catch(() => {}); } catch (e) { report.notes.push('restore: ' + e.message); } }
    report.verdict = 'launchFailed';
    this._bk.pushHist(this, id, { time: Date.now(), before: report.before.length, after: report.after.length, fixed: [], failed: report.failed.map(x => ({ type: x.type, id: x.id, error: x.error })), rolledBack: report.rolledBack, backup: pre, notes: ['launchFailed'], verdict: 'launchFailed' });
    return report;
  };

  // ---------- OptiFine вместо Sodium/Iris (только Fabric через OptiFabric) ----------
  P.optifineRoute = async function (id) {
    const i = this.read(id);
    if (i.loader !== 'fabric') return { ok: false, reason: 'loader' };
    let list = []; try { list = await U.fetchJSON('https://bmclapi2.bangbang93.com/optifine/' + encodeURIComponent(i.mc)); } catch (_) {}
    const rank = x => { const m = String(x.patch || '').match(/^([A-Za-z])(\d+)/); return m ? m[1].toUpperCase().charCodeAt(0) * 100 + (+m[2]) : 0; };
    const pick = (Array.isArray(list) ? list : []).filter(x => x && x.mcversion === i.mc && x.type && x.patch && /^[A-Za-z0-9_]+$/.test(x.type + x.patch)).sort((a, b) => (+(b.type === 'HD_U') - +(a.type === 'HD_U')) || rank(b) - rank(a))[0];
    if (!pick) return { ok: false, reason: 'noOptifine' };
    const of = await MR.versions('optifabric', { loaders: ['fabric'], game_versions: [i.mc] }).catch(() => []);
    if (!of.length) return { ok: false, reason: 'noOptifabric' };
    await this.content(id, 'mod').catch(() => {});
    const meta = this.meta(id), dir = this.contentDir(id, 'mod');
    for (const [k, m] of Object.entries(meta)) if (k.startsWith('mod/') && OF_CONFLICT.includes(m.slug)) { try { this.disableFile(id, k.slice(4)); } catch (_) {} }
    const name = `OptiFine_${i.mc}_${pick.type}_${pick.patch}.jar`;
    await U.download(`https://bmclapi2.bangbang93.com/optifine/${encodeURIComponent(i.mc)}/${pick.type}/${pick.patch}`, path.join(dir, name));
    await this.installProject(id, 'optifabric', MR.best(of).id);
    const j = this.read(id); j.optifine = pick.patch; this.write(j);
    return { ok: true, installed: ['OptiFine ' + pick.type.replace('_', ' ') + ' ' + pick.patch, 'OptiFabric'] };
  };

  // ---------- набор оптимизации под версию ----------
  // Сначала обычный набор (Sodium, Lithium, Iris…). Если Sodium или Iris под эту версию нет, подбираем запасные моды;
  // для сборок с шейдерами — OptiFine (через OptiFabric), он работает «так себе», зато играбельно и даёт шейдеры.
  P.optimizeStack = async function (id, o = {}) {
    const base = await this.optimize(id);                                   // OPT_MODS: ставится то, что есть под версию
    const installed = [...base.installed], skipped = [...base.skipped], notes = [];
    const i = this.read(id);
    if (i.loader === 'fabric' || i.loader === 'quilt') {
      await this.content(id, 'mod').catch(() => {});
      let slugs = projSlugs(this, id);
      const wantShaders = o.shaders !== false;
      const noSodium = !slugs.has('sodium'), noIris = !slugs.has('iris');
      if (i.loader === 'fabric' && (noSodium || (wantShaders && noIris))) {
        const r = await this.optifineRoute(id).catch(e => ({ ok: false, reason: e.message }));
        if (r.ok) { installed.push(...r.installed); notes.push({ key: 'noteOptifine', v: i.mc }); }
        else notes.push({ key: 'noteNoOptifine', v: i.mc });
      }
      slugs = projSlugs(this, id);
      // запасные моды оптимизации для старых версий
      if (noSodium || !slugs.has('lithium')) {
        const got = new Set();
        for (const s of OLD_ALT) {
          if (s === 'phosphor' && got.has('starlight')) continue;           // два движка света конфликтуют
          const p = (await MR.projects([s]).catch(() => []))[0]; if (!p || projIds(this, id).has(p.id)) { if (p) got.add(s); continue; }
          try { installed.push(...await this.installProject(id, p.id)); got.add(s); } catch (_) {}
        }
      }
      // «как у OptiFine» отдельными модами — для сборок Vox и только если настоящий OptiFine не ставили
      if (o.parity && !this.read(id).optifine) for (const s of PARITY) {
        const p = (await MR.projects([s]).catch(() => []))[0]; if (!p || projIds(this, id).has(p.id)) continue;
        try { installed.push(...await this.installProject(id, p.id)); } catch (_) {}
      }
    }
    return { installed: [...new Set(installed)], skipped, notes };
  };

  // ---------- CustomSkinLoader: чужие скины и плащи Ely.by (и Mojang) в игре ----------
  // Конфиг CustomSkinLoader: сначала Mojang (лицензионные скины), затем Ely.by. Пишется только если файла ещё нет — настройки игрока не трогаем.
  const CSL_CONFIG = { enable: true, loadlist: [{ name: 'Mojang', type: 'MojangAPI' }, { name: 'ElyBy', type: 'ElyByAPI' }] };
  P.writeSkinConfig = function (id) {
    const f = path.join(this.game(id), 'CustomSkinLoader', 'CustomSkinLoader.json');
    if (U.exists(f)) return false;
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(CSL_CONFIG, null, 2)); return true;
  };
  P.ensureSkinLoader = async function (id) {
    const i0 = this.read(id); if (i0.loader === 'vanilla') return null;
    // По умолчанию мод ВЫКЛЮЧЕН: лицензионные скины и так видны всем без него, а CustomSkinLoader у хоста открытого мира (LAN)
    // подменяет загрузку скина, и другие игроки видят хоста без скина. Включается галочкой в настройках.
    if (this.store.settings.skinLoader !== true) {
      if (!i0.cslTried) return null;                                          // мод ставили не мы — не трогаем
      await this.content(id, 'mod').catch(() => {});
      let n = 0;
      for (const [k, m] of Object.entries(this.meta(id))) if (k.startsWith('mod/') && m.slug === 'customskinloader') { try { if (U.exists(path.join(this.contentDir(id, 'mod'), k.slice(4)))) { this.disableFile(id, k.slice(4)); n++; } } catch (_) {} }
      const j0 = this.read(id); delete j0.cslTried; this.write(j0);
      return n ? { title: 'CustomSkinLoader', off: true } : null;
    }
    const i = this.read(id); if (i.cslTried === i.mc) return null;
    await this.content(id, 'mod').catch(() => {});
    if (projSlugs(this, id).has('customskinloader')) { this.writeSkinConfig(id); return null; }
    const list = await MR.versions('customskinloader', { loaders: modLoaders(i.loader), game_versions: [i.mc] }).catch(() => null);
    if (list === null) return null;                                           // нет сети — попробуем в следующий запуск, а не «одна попытка навсегда»
    const j = this.read(id); j.cslTried = i.mc; this.write(j);                // сеть была: для этой версии игры мода нет или он поставлен — больше не спрашиваем
    if (!list.length) return null;
    await this.installProject(id, 'customskinloader', MR.best(list).id);
    this.writeSkinConfig(id);
    return { title: 'CustomSkinLoader' };
  };

  // ---------- проверка перед запуском игры (быстрая, без сети, если всё в порядке) ----------
  P.preflight = async function (id) {
    const st = this.store.settings, out = { fixed: [], failed: [] };
    if (st.preflight === false) {
      try { const s = await withTimeout(this.ensureSkinLoader(id), 30000); if (s) out.fixed.push({ type: 'skin', id: 'customskinloader', title: s.title, action: s.off ? 'disabled' : 'installed' }); } catch (_) {}
      return out;
    }
    try {
      // Если есть что чинить — сначала точка восстановления (раньше авто-починка перед запуском менялась без копии)
      if (this.repairPlan(id).length) { try { makeBackup(this, id, 'snap-', { reason: 'preflight' }); pruneBackups(this, id); } catch (_) {} }
      // По таймауту движок получает сигнал остановки, иначе он продолжал бы менять моды уже во время запуска игры
      const tok = { stop: false}, run = this.smartRepair(id, { cancel: tok });
      const r = await withTimeout(run, 45000); if (r) { out.fixed.push(...r.fixed); out.failed.push(...r.failed); } else tok.stop = true;
    } catch (_) {}
    try { const s = await withTimeout(this.ensureSkinLoader(id), 30000); if (s) out.fixed.push({ type: 'skin', id: 'customskinloader', title: s.title, action: s.off ? 'disabled' : 'installed' }); } catch (_) {}
    if (out.fixed.length) this.emit('repair', { id, ...out });
    return out;
  };
  P._bk = { makeBackup, pushHist, pruneBackups, restoreMods, cloneTree, jarKeys };   // для Mod Manager: те же копии и та же история «Отменить»
};
module.exports.OPT_CONFLICT = OF_CONFLICT;
