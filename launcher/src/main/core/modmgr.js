'use strict';
// Advanced Mod Manager: понятный статус каждого мода и безопасная замена только по явному разрешению.
//  • modReport(id)   — по каждому моду: ok / warn / bad и список проблем РАЗНЫХ типов (см. ISSUE ниже). Ничего не меняет.
//  • replacePlan(id, file) — что предлагается поставить вместо мода. Ничего не меняет и не скачивает.
//  • replaceApply(id, file, plan) — замена после подтверждения: копия модов → скачивание → проверка jar → старый файл отключается (.disabled, не удаляется) →
//    запись в историю, откуда её можно отменить («Отменить» в диагностике). При любой ошибке всё возвращается как было.
// Рабочие моды сами нигде не заменяются: заменяются только по этому вызову, который делает пользователь.
const fs = require('fs'), path = require('path');
const U = require('./util'), MR = require('./modrinth'), Compat = require('./compat'), Resolver = require('./resolver');
const { SUSPECT } = require('./checker');

// Типы проблем (в интерфейсе у каждого свой значок и текст):
//   missingdep — не хватает обязательного мода          missinglib — не хватает библиотеки (Fabric API, Cloth Config и т.п.)
//   depver     — зависимость есть, но не той версии     incompat   — мод не подходит под версию игры/загрузчик/Java
//   conflict   — мод сам заявил о несовместимости       dup        — один мод установлен дважды
//   potential  — возможный конфликт (НЕ подтверждён)    unstable   — бета/альфа-версия       unknown — данные мода не прочитаны
const BAD = new Set(['missingdep', 'missinglib', 'depver', 'incompat', 'conflict', 'dup']);
const LIBS = new Set(['fabric-api', 'fabric-language-kotlin', 'cloth-config', 'cloth-config2', 'architectury', 'geckolib', 'owo-lib', 'collective', 'balm', 'midnightlib', 'yet_another_config_lib_v3', 'yacl', 'forge-config-api-port', 'puzzleslib', 'bookshelf', 'citadel', 'creativecore', 'playeranimator', 'kotlinforforge', 'moonlight', 'resourcefullib', 'resourcefulconfig', 'terrablender', 'ftb-library', 'ftb-teams', 'fabric-permissions-api-v0', 'placeholder-api', 'polymer', 'trinkets', 'cardinal-components']);
const isLib = id => LIBS.has(id) || /(^|[-_])(lib|library|api|core|config)\d*$/.test(id);
const modLoaders = l => l === 'quilt' ? ['quilt', 'fabric'] : [l];
const bare = f => f.replace(/\.disabled$/, '');

module.exports = Instances => {
  const P = Instances.prototype;

  P.modReport = async function (id) {
    const i = this.read(id), rows = await this.content(id, 'mod'), meta = this.meta(id), dir = this.contentDir(id, 'mod');
    const by = new Map(rows.map(r => [r.file, { file: r.file, title: r.title, version: r.version, enabled: r.enabled, pid: r.pid, known: r.known, icon: r.icon, issues: [] }]));
    const add = (file, issue) => { const r = by.get(file); if (r && !r.issues.some(x => x.type === issue.type && x.id === issue.id)) r.issues.push(issue); };
    let scanFiles = [];
    if (i.loader && i.loader !== 'vanilla') {
      const sc = Compat.scan(dir, i.mc, i.loader, Resolver.ctxOf(i, this.javaMajor(id)));
      scanFiles = sc.mods;
      for (const p of sc.problems) {
        if (p.type === 'wrongmc') add(p.file, { type: 'incompat', why: 'mc', need: p.need, have: i.mc });
        else if (p.type === 'loaderver') add(p.file, { type: 'incompat', why: 'loader', need: p.need, have: p.have });
        else if (p.type === 'javaver') add(p.file, { type: 'incompat', why: 'java', need: p.need, have: p.have });
        else if (p.type === 'missing') add(p.byFile, { type: isLib(p.id) ? 'missinglib' : 'missingdep', id: p.id });
        else if (p.type === 'depver') add(p.byFile, { type: 'depver', id: p.id, need: p.need, have: p.have });
        else if (p.type === 'conflict') { add(p.file, { type: 'conflict', id: p.with, version: p.withVersion }); if (p.withFile) add(p.withFile, { type: 'conflict', id: p.id }); }
        else if (p.type === 'dup') for (const f of p.files) add(f, { type: 'dup', id: p.id, files: p.files });
      }
      // метаданные не прочитаны → «неизвестно» (совместимость такого мода проверить нельзя)
      for (const f of scanFiles) if (!f.mods.length) add(f.file, { type: 'unknown' });
      // возможные (неподтверждённые) конфликты — по списку известных пар
      const named = scanFiles.filter(f => f.mods.length).map(f => ({ file: f.file, key: (f.file + ' ' + f.mods.map(m => m.id).join(' ')).toLowerCase() }));
      for (const [a, b] of SUSPECT) {
        const A = named.filter(n => a.test(n.key)), B = named.filter(n => b.test(n.key) && !A.includes(n));
        for (const x of A) for (const y of B) { add(x.file, { type: 'potential', with: by.get(y.file).title }); add(y.file, { type: 'potential', with: by.get(x.file).title }); }
      }
    }
    for (const r of by.values()) {
      const m = meta['mod/' + bare(r.file)] || {};
      if (r.enabled && m.vtype && m.vtype !== 'release') r.issues.push({ type: 'unstable', vtype: m.vtype });
      r.status = !r.enabled ? 'off' : r.issues.some(x => BAD.has(x.type)) ? 'bad' : r.issues.length ? 'warn' : 'ok';
    }
    const list = [...by.values()], counts = { ok: 0, warn: 0, bad: 0, off: 0 }; for (const r of list) counts[r.status]++;
    return { rows: list, counts, mc: i.mc, loader: i.loader };
  };

  // ---- замена: сначала план (без изменений), затем применение после подтверждения ----
  P.replacePlan = async function (id, file) {
    const i = this.read(id), m = this.meta(id)['mod/' + bare(file)] || {};
    const from = { title: m.title || bare(file).replace(/\.jar$/i, ''), version: m.version || '', vtype: m.vtype || '' };
    if (m.project_id) {
      const list = Resolver.rank(await MR.versions(m.project_id, { loaders: modLoaders(i.loader), game_versions: [i.mc] }).catch(() => []));
      const cand = list.find(v => v.id !== m.version_id);
      if (cand) {
        let older = false; try { const cur = m.version_id && await MR.version(m.version_id); older = !!(cur && new Date(cand.date_published) < new Date(cur.date_published)); } catch (_) {}
        return { kind: 'version', file, from, to: { title: m.title || from.title, version: cand.version_number, vtype: cand.version_type, versionId: cand.id, pid: m.project_id }, unstable: cand.version_type !== 'release', older };
      }
    }
    const alt = await this.findReplacement(id, { pid: m.project_id, title: from.title, mc: i.mc, loader: i.loader }).catch(() => null);
    if (alt) return { kind: 'alternative', file, from, to: { title: alt.title, pid: alt.id, version: '', vtype: '' }, unstable: false, older: false };
    return { kind: 'none', file, from };
  };
  P.replaceApply = async function (id, file, plan) {
    if (!file || file !== path.basename(file) || !/\.jar(\.disabled)?$/i.test(file)) throw new Error('err:badFile');
    if (!plan || !['version', 'alternative'].includes(plan.kind)) throw new Error('err:badPlan');
    return this.withLock(id, async () => {
      const i = this.read(id), dir = this.contentDir(id, 'mod'), old = path.join(dir, file);
      if (!U.exists(old)) throw new Error('err:badFile');
      const m = { ...(this.meta(id)['mod/' + bare(file)] || {}) }, B = this._bk, bk = B.makeBackup(this, id, 'repair-');
      let title = m.title || bare(file), to = '', created = '';
      try {
        if (plan.kind === 'version') {
          const v = await MR.version(String(plan.versionId || (plan.to && plan.to.versionId) || ''));
          if (!v || !m.project_id || v.project_id !== m.project_id || !(v.game_versions || []).includes(i.mc)) throw new Error('err:badPlan');   // версию берём только того же проекта и под эту игру
          const f = MR.primaryFile(v), dest = path.join(dir, path.basename(f.filename)), existed = U.exists(dest);
          await U.download(f.url, dest, { sha1: f.hashes.sha1, size: f.size }); if (!existed) created = dest;
          const r = Resolver.verifyJar(dest, Resolver.ctxOf(i, this.javaMajor(id)));
          if (!r.ok) throw new Error('err:incompat');
          const meta = this.meta(id); meta['mod/' + f.filename] = { size: f.size, sha1: f.hashes.sha1, looked: true, project_id: m.project_id, slug: m.slug, version_id: v.id, title: m.title, icon: m.icon, version: v.version_number, vtype: v.version_type }; this.saveMeta(id, meta);
          if (path.basename(f.filename) !== bare(file)) this.disableFile(id, file);
          to = v.version_number;
        } else {
          await this.installProject(id, String(plan.pid || (plan.to && plan.to.pid) || ''));
          this.disableFile(id, file); to = (plan.to && plan.to.title) || '';
        }
      } catch (e) {
        try { if (created) fs.rmSync(created, { force: true }); B.restoreMods(this, id, bk); } catch (_) {}
        throw e;
      }
      const time = Date.now();
      B.pushHist(this, id, { time, before: 1, after: 0, fixed: [{ type: 'replace', id: m.slug || bare(file), title, action: plan.kind === 'version' ? 'updated' : 'replaced', to }], failed: [], rolledBack: false, backup: bk, notes: ['modmgr'] });
      B.pruneBackups(this, id); await this.content(id, 'mod').catch(() => {});
      return { ok: true, time, title, to };
    });
  };
};
