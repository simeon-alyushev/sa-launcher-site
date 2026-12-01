'use strict';
// Движок починки сборки. Один понятный конвейер вместо цепочки «если… иначе отключить»:
//   1) диагностика — проблемы из статической проверки jar и из лога вылета приводятся к одному виду;
//   2) по одной проблеме за раз; после каждого шага проверка запускается заново, поэтому устаревших шагов не бывает;
//   3) у каждой проблемы своя «лестница»: обновить → заменить → поставить зависимость → отключить (последнее средство);
//   4) предохранители:
//        • «слабое» подозрение (мод просто назван в crash-report) моды не отключает — только пробует обновить;
//        • зависимости Forge, которых нет в сборке, сами по себе мод не отключают (там много встроенного в загрузчик);
//        • библиотеки, на которых держатся десятки модов (Fabric API и т. п.), не отключаются — это отдельная ошибка;
//        • массовое отключение (больше четверти сборки) останавливает починку и честно сообщается;
//   5) у каждого шага есть запись с исходом (fixed / failed) и причиной — тихих отказов нет.
const fs = require('fs');
const path = require('path');
const U = require('./util');
const Compat = require('./compat');
const Resolver = require('./resolver');

const ORDER = { dup: 0, wrongmc: 1, loaderver: 2, javaver: 2, conflict: 3, depver: 4, missing: 5, wrong: 6, suspect: 7 };
// Библиотеки: на них держатся другие моды, автоматически не отключаются
const PROTECTED = new Set(['fabric-api', 'fabric-language-kotlin', 'architectury', 'cloth-config', 'geckolib', 'curios', 'collective', 'balm', 'bookshelf', 'forge-config-api-port', 'puzzleslib']);
// При конфликте двух модов отключается тот, что не из этого списка
const KEEP = new Set([...PROTECTED, 'sodium', 'lithium', 'iris']);

const key = p => p.type + ':' + p.id + ':' + (p.by || '');
const brief = p => ({ type: p.type, id: p.id, name: p.name, need: p.need });

// Активные (не отключённые) моды: id -> [{ file, version, name }]
function activeIndex(dir, loader) {
  const map = {}; let names = [];
  try { names = fs.readdirSync(dir).filter(f => /\.jar$/i.test(f)); } catch (_) {}
  for (const f of names) {
    const mods = Compat.readJar(path.join(dir, f)).mods, fam = mods.filter(m => Compat.inFamily(m.kind, loader)), use = fam.length ? fam : mods;
    for (const m of use) (map[m.id] = map[m.id] || []).push({ file: f, version: m.version, name: m.name });
  }
  return map;
}
const idOfFile = (dir, file) => { const mods = Compat.readJar(path.join(dir, file)).mods; return mods[0] ? mods[0].id : file.replace(/\.jar(\.disabled)?$/i, ''); };

// Диагностика: статическая проверка + проблемы, названные в логе вылета (extra)
function diagnose(inst, id, extra = []) {
  const i = inst.read(id), dir = inst.contentDir(id, 'mod');
  const stat = Compat.scan(dir, i.mc, i.loader, Resolver.ctxOf(i, inst.javaMajor(id))).problems;
  const out = [...stat];
  if (extra.length) {
    const act = activeIndex(dir, i.loader), first = mid => (act[String(mid || '').toLowerCase()] || [])[0];
    for (const x of extra) {
      const mid = String(x.id || '').toLowerCase(), by = x.by ? String(x.by).toLowerCase() : '';
      if (x.type === 'missing') {
        if (stat.some(p => (p.type === 'missing' || p.type === 'depver') && p.id === mid)) continue;
        out.push({ type: 'missing', id: mid, by, byFile: (first(by) || {}).file, name: by || mid, crash: true });
      } else if (x.type === 'wrong') {
        if (stat.some(p => p.type === 'depver' && p.id === mid)) continue;
        if (first(mid)) out.push({ type: 'wrong', id: mid, by, byFile: (first(by) || {}).file, file: first(mid).file, name: first(mid).name || mid, crash: true });
      } else if (x.type === 'wrongmc') {
        if (stat.some(p => p.type === 'wrongmc' && p.id === mid)) continue;
        if (first(mid)) out.push({ type: 'wrongmc', id: mid, file: first(mid).file, name: first(mid).name || mid, crash: true });
      } else if (x.type === 'suspect') {
        if (first(mid)) out.push({ type: 'suspect', id: mid, file: first(mid).file, name: first(mid).name || mid, weak: !!x.weak, crash: true });
      }
    }
  }
  return out.sort((a, b) => (ORDER[a.type] ?? 9) - (ORDER[b.type] ?? 9));
}

// План без изменений на диске: что именно будет затронуто
function plan(inst, id, extra = []) { return diagnose(inst, id, extra).map(brief); }

async function run(inst, id, o = {}) {
  const i = inst.read(id), res = { fixed: [], failed: [], disabled: 0, aborted: '' };
  if (i.loader === 'vanilla') return res;
  const dir = inst.contentDir(id, 'mod'); if (!U.exists(dir)) return res;
  const exists = f => !!f && U.exists(path.join(dir, f));
  const total = Object.values(activeIndex(dir, i.loader)).reduce((n, a) => n + a.length, 0);
  const limit = o.maxDisable != null ? o.maxDisable : Math.max(3, Math.ceil(total * 0.25));
  const tried = new Set(), off = new Set();      // off: id модов, которые отключили мы сами (для каскада)
  let net = null;
  const online = async () => (net == null ? (net = await inst.online().catch(() => false)) : net);
  const fail = (p, error) => res.failed.push({ type: p.type, id: p.id, error });
  const done = (p, action, extra = {}) => res.fixed.push({ type: p.type, id: p.id, title: p.name, action, ...extra });

  // Отключение — только через этот предохранитель
  const disable = (file, p, why) => {
    if (!exists(file)) return false;
    const mid = idOfFile(dir, file);
    if (PROTECTED.has(mid)) { res.failed.push({ type: p.type, id: mid, error: 'protected' }); return false; }
    if (res.disabled >= limit) { res.aborted = 'limit'; return false; }
    inst.disableFile(id, file); res.disabled++; off.add(mid);
    res.fixed.push({ type: p.type, id: mid, title: (p.by && mid === p.by ? p.name : null) || (mid === p.id ? p.name : mid), action: 'disabled', why });
    return true;
  };
  const metaOf = f => inst.meta(id)['mod/' + String(f || '').replace(/\.disabled$/, '')] || {};
  const retry = async (file, accept) => { const m = metaOf(file); return m.project_id ? inst.retarget(id, m.project_id, accept, m.version_id).catch(() => null) : null; };

  const fix = {
    dup(p) {
      const files = p.files.filter(exists); if (files.length < 2) return;
      const ver = f => { const m = Compat.readJar(path.join(dir, f)).mods.find(x => x.id === p.id); return m ? m.version : null; };
      files.sort((a, b) => Compat.cmpVer(ver(b), ver(a)) || fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs);
      files.slice(1).forEach(f => inst.disableFile(id, f));
      done({ type: 'dup', id: p.id, name: p.id }, 'disabled');
    },
    async wrongmc(p) {
      if (!exists(p.file)) return;
      if (!(await online())) return fail(p, 'offline');
      const r = await inst.replaceMod(id, p.file, { allowDisable: false });
      if (r.action === 'disabled') { if (!disable(p.file, { ...p, name: r.title }, p.need ? 'minecraft ' + p.need : 'minecraft')) { if (!res.aborted && !res.failed.some(x => x.id === p.id)) fail(p, 'nofix'); } }
      else done({ ...p, name: r.title }, r.action, { to: r.to });
    },
    async loaderver(p) {
      if (!exists(p.file)) return;
      if (!(await online())) return fail(p, 'offline');
      const ok = await retry(p.file, () => true);
      if (ok) { if (exists(p.file)) inst.disableFile(id, p.file); return done(p, 'updated'); }
      disable(p.file, p, (p.type === 'javaver' ? 'java ' : 'fabric-loader ') + p.need);
    },
    async depver(p) {
      if (!(await online())) return fail(p, 'offline');
      const match = pr => p.soft ? Compat.forgeVersionMatch(p.need, pr.version) : Compat.fabricMatch(p.need.split(' | '), pr.version);
      // 1) другая версия самой зависимости (Sodium 0.9.5b вместо 0.9.6)
      let ok = exists(p.file) ? await retry(p.file, (d, mod) => match(mod)) : null;
      if (ok) { if (exists(p.file)) inst.disableFile(id, p.file); return done({ ...p, name: metaOf(ok.file).title || p.id }, 'updated'); }
      // 2) другая версия мода, которому она нужна
      ok = exists(p.byFile) ? await retry(p.byFile, (d, mod) => { const dep = (mod.deps || []).find(x => x.id === p.id); return !dep || (p.soft ? Compat.forgeVersionMatch(dep.pred, p.have) : Compat.fabricMatch(dep.pred, p.have)); }) : null;
      if (ok) { if (exists(p.byFile)) inst.disableFile(id, p.byFile); return done({ ...p, id: p.by }, 'updated'); }
      // 3) последнее средство. Для Forge без явных доказательств мод не трогаем.
      if (p.soft) return fail(p, 'depver');
      disable(p.byFile, { ...p, id: p.by }, p.id + ' ' + p.need);
    },
    async javaver(p) { return fix.loaderver(p); },
    async conflict(p) {
      if (!exists(p.file)) return;
      if (!(await online())) return fail(p, 'offline');
      const ok = await retry(p.file, (d, mod) => { const bp = (mod.breaks || {})[p.with]; return !bp || !Compat.fabricMatch(bp, p.withVersion); });
      if (ok) { if (exists(p.file)) inst.disableFile(id, p.file); return done(p, 'updated'); }
      const keepMine = KEEP.has(p.id) && !KEEP.has(p.with);
      if (keepMine) disable(p.withFile, { ...p, id: p.with, name: p.with }, p.id); else disable(p.file, p, p.with);
    },
    async missing(p) {
      // Зависимость отключили мы сами — тем, кому она нужна, без неё не запуститься (каскад, он тоже считается в лимит)
      if (off.has(p.id)) return exists(p.byFile) ? void disable(p.byFile, { ...p, id: p.by }, p.id) : undefined;
      if (!(await online())) return fail(p, 'offline');
      let r = null; try { r = await inst.resolveDep(id, p.id); } catch (_) {}
      if (r) return done({ ...p, name: r.title }, 'installed');
      if (p.soft && !p.crash) return fail(p, 'missing');             // у Forge «нет мода» может значить «встроен в загрузчик» — не отключаем
      if (!exists(p.byFile)) return fail(p, 'missing');
      disable(p.byFile, { ...p, id: p.by }, p.id);
    },
    async wrong(p) {
      if (!(await online())) return fail(p, 'offline');
      let ok = exists(p.file) ? await retry(p.file, () => true) : null;
      if (!ok) { // мод не из Modrinth по хэшу — пробуем найти проект по id
        const proj = await inst.findProject(p.id);
        if (proj) { try { await inst.installProject(id, proj.id); ok = true; } catch (_) {} }
      }
      if (ok) { if (exists(p.file) && ok !== true) inst.disableFile(id, p.file); return done(p, 'updated'); }
      if (exists(p.byFile)) disable(p.byFile, { ...p, id: p.by }, p.id); else fail(p, 'nofix');
    },
    async suspect(p) {
      if (!exists(p.file)) return;
      if (!(await online())) return fail(p, 'offline');
      const ok = await retry(p.file, () => true);
      if (ok) { if (exists(p.file)) inst.disableFile(id, p.file); return done(p, 'updated'); }
      if (p.weak) return fail(p, 'unconfirmed');                      // просто упомянут в отчёте о вылете — это не доказательство
      disable(p.file, p, 'crash');
    }
  };

  let dirty = true;
  for (let step = 0; step < 80 && !res.aborted; step++) {
    if (o.cancel && o.cancel.stop) { res.aborted = 'cancel'; break; }      // вызывающий опоздал по времени — новых шагов не начинаем
    if (dirty) { await inst.content(id, 'mod').catch(() => {}); dirty = false; }
    const todo = diagnose(inst, id, o.extra || []).filter(p => !tried.has(key(p)));
    if (!todo.length) break;
    const p = todo[0]; tried.add(key(p));
    const before = res.fixed.length + res.failed.length;
    try { await fix[p.type](p); } catch (e) { fail(p, e.message); }
    if (res.fixed.length + res.failed.length !== before) dirty = true;
  }
  if (res.aborted === 'limit') res.failed.push({ type: 'repair', id: 'limit', error: 'limit' });
  await inst.content(id, 'mod').catch(() => {});
  return res;
}

module.exports = { run, plan, diagnose, activeIndex, PROTECTED };
