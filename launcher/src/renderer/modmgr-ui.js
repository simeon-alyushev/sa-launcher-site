/* Advanced Mod Manager (интерфейс): статусы модов, типы проблем, фильтр и замена с подтверждением. Подключается после checker-ui.js. */
(function () {
  'use strict';
  const L = () => (S.settings.lang === 'ru' || S.settings.lang === 'uk') ? 'ru' : 'en';
  const TX = {
    ru: {
      all: 'Все', bad: 'Проблемы', warn: 'Предупреждения', replace: 'Заменить…', loading: 'Ищу подходящую версию…', title: 'Замена мода', cancel: 'Отмена', do: 'Заменить', working: 'Заменяю…',
      none: 'Подходящей замены не нашлось. Мод остаётся как есть — ничего не изменено.', from: 'Сейчас', to: 'Будет', keep: 'Старый файл не удаляется: он получит расширение .disabled. Перед заменой делается копия модов, замену можно отменить в «Починка и диагностика».',
      unstableW: 'Это бета/альфа-версия — она может работать нестабильно.', olderW: 'Это более старая версия, чем установленная.', altW: 'Это другой мод, а не новая версия этого. Проверьте, что он вам подходит.', done: 'Заменено', failed: 'Не удалось заменить',
      t: { missingdep: 'Не хватает мода', missinglib: 'Не хватает библиотеки', depver: 'Зависимость не той версии', incompat: 'Не подходит', conflict: 'Конфликт', dup: 'Дубль', potential: 'Возможный конфликт', unstable: 'Нестабильная версия', unknown: 'Не изучен' },
      d: {
        missingdep: p => `нужен мод «${p.id}»`, missinglib: p => `нужна библиотека «${p.id}»`, depver: p => `«${p.id}» нужен ${p.need}, стоит ${p.have}`,
        incompat: p => p.why === 'mc' ? `для Minecraft ${p.need}, а у вас ${p.have}` : p.why === 'loader' ? `нужен загрузчик ${p.need}, стоит ${p.have}` : `нужна Java ${p.need}, будет ${p.have}`,
        conflict: p => `заявлена несовместимость с «${p.id}»`, dup: p => `установлен дважды (${p.files.join(', ')})`, potential: p => `часто не работает вместе с «${p.with}» (не подтверждено)`, unstable: p => p.vtype === 'alpha' ? 'альфа-версия' : 'бета-версия', unknown: () => 'не удалось прочитать данные мода — совместимость не проверена'
      }
    },
    en: {
      all: 'All', bad: 'Problems', warn: 'Warnings', replace: 'Replace…', loading: 'Looking for a suitable version…', title: 'Replace mod', cancel: 'Cancel', do: 'Replace', working: 'Replacing…',
      none: 'No suitable replacement was found. The mod stays as it is — nothing was changed.', from: 'Now', to: 'Will be', keep: 'The old file is not deleted: it gets a .disabled extension. A copy of the mods is made first, and the replacement can be undone in “Repair & diagnostics”.',
      unstableW: 'This is a beta/alpha version — it may be unstable.', olderW: 'This is an older version than the installed one.', altW: 'This is a different mod, not a new version of this one. Make sure it suits you.', done: 'Replaced', failed: 'Could not replace',
      t: { missingdep: 'Missing mod', missinglib: 'Missing library', depver: 'Wrong dependency version', incompat: 'Incompatible', conflict: 'Conflict', dup: 'Duplicate', potential: 'Possible conflict', unstable: 'Unstable version', unknown: 'Unknown' },
      d: {
        missingdep: p => `needs mod “${p.id}”`, missinglib: p => `needs library “${p.id}”`, depver: p => `“${p.id}” must be ${p.need}, installed ${p.have}`,
        incompat: p => p.why === 'mc' ? `built for Minecraft ${p.need}, you have ${p.have}` : p.why === 'loader' ? `needs loader ${p.need}, installed ${p.have}` : `needs Java ${p.need}, will run on ${p.have}`,
        conflict: p => `declares itself incompatible with “${p.id}”`, dup: p => `installed twice (${p.files.join(', ')})`, potential: p => `often does not work with “${p.with}” (unconfirmed)`, unstable: p => p.vtype === 'alpha' ? 'alpha version' : 'beta version', unknown: () => 'mod data could not be read — compatibility not verified'
      }
    }
  };
  const X = () => TX[L()];
  const BAD = new Set(['missingdep', 'missinglib', 'depver', 'incompat', 'conflict', 'dup']);
  const COL = t => BAD.has(t) ? '#f87171' : '#fbbf24';
  let filter = 'all';
  const issueText = it => { try { return X().d[it.type](it); } catch (_) { return it.type; } };
  const filter_ = rows => rows.filter(r => filter === 'all' || (filter === 'bad' ? r.status === 'bad' : r.status === 'bad' || r.status === 'warn'));
  const bar = c => { const x = X(), chip = (k, label, n) => `<button class="btn sm ${filter === k ? 'p' : ''}" data-mf="${k}">${esc(label)}${n != null ? ' · ' + n : ''}</button>`; return `<div class="row" style="gap:6px;margin:-4px 0 10px">${chip('all', x.all)}${chip('bad', x.bad, c.bad)}${chip('warn', x.warn, c.warn + c.bad)}</div>`; };
  const issues = r => !r.issues.length ? '' : `<div class="sm" style="display:grid;gap:2px;margin-top:4px">${r.issues.map(it => `<div style="color:${COL(it.type)}"><b>${esc(X().t[it.type])}</b><span class="mu"> — ${esc(issueText(it))}</span></div>`).join('')}</div>`;
  const replaceBtn = r => (r.enabled && r.pid && r.status !== 'ok') || (r.enabled && r.status === 'bad') ? `<button class="btn sm" data-repl="${esc(r.file)}">${esc(X().replace)}</button>` : '';

  async function replace(id, file) {
    const x = X(); modal(`<h2>${ic('refresh')} ${esc(x.title)}</h2><div class="mu">${esc(x.loading)}</div>`);
    let plan; try { plan = await api('mods:plan', { id, file }); } catch (e) { closeModal(); return toast(String(e && e.message || e), 'err'); }
    if (plan.kind === 'none') return modal(`<h2>${ic('refresh')} ${esc(x.title)}</h2><p>${esc(plan.from.title)}</p><p class="mu">${esc(x.none)}</p><div class="foot"><button class="btn" data-close>OK</button></div>`);
    const v = o => `${esc(o.title)}${o.version ? ' ' + esc(o.version) : ''}${o.vtype && o.vtype !== 'release' ? ` <span class="tag">${esc(o.vtype)}</span>` : ''}`;
    const warns = [plan.unstable && x.unstableW, plan.older && x.olderW, plan.kind === 'alternative' && x.altW].filter(Boolean);
    modal(`<h2>${ic('refresh')} ${esc(x.title)}</h2>
      <div style="display:grid;gap:6px;margin:8px 0"><div><span class="mu">${esc(x.from)}:</span> <b>${v(plan.from)}</b></div><div><span class="mu">${esc(x.to)}:</span> <b>${v(plan.to)}</b></div></div>
      ${warns.map(w => `<div style="color:#fbbf24;margin:4px 0">! ${esc(w)}</div>`).join('')}<p class="mu sm">${esc(x.keep)}</p>
      <div class="foot"><button class="btn" data-close>${esc(x.cancel)}</button><button class="btn p" id="mmdo">${esc(x.do)}</button></div>`);
    $('#mmdo').onclick = async () => {
      const b = $('#mmdo'); b.disabled = true; b.textContent = x.working;
      try { await api('mods:apply', { id, file, plan }); closeModal(); toast(`${x.done}: ${plan.from.title}`, 'ok'); }
      catch (e) { closeModal(); toast(`${x.failed}: ${String(e && e.message || e).replace(/^Error: (err:)?/, '')}`, 'err'); }
      if (S.view === 'inst' && S.tab === 'mods') renderTab();
    };
  }
  // Окошко после установки мода: что подтянулось автоматически, а что нужно поставить вручную
  const DEPS = {
    ru: { title: 'Установлены зависимости', need: t => `Моду «${t}» нужны другие моды — они установлены автоматически:`, miss: 'Не удалось найти (поставь вручную):', ok: 'Понятно' },
    en: { title: 'Dependencies installed', need: t => `"${t}" needs other mods — they were installed automatically:`, miss: 'Could not find (install manually):', ok: 'Got it' }
  };
  const onDeps = d => {
    const x = DEPS[L()] || DEPS.en;
    modal(`<h2>${ic('check')} ${esc(x.title)}</h2>${d.installed.length ? `<p>${esc(x.need(d.title))}</p><ul>${d.installed.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}${d.missing.length ? `<p style="color:#fbbf24">${esc(x.miss)}</p><ul>${d.missing.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}<div class="foot"><button class="btn p" data-close>${esc(x.ok)}</button></div>`);
  };
  const onUnstable = d => toast(`${d.title} ${d.version}: ${X().d.unstable(d)}`, '');
  window.SAMods = { filter: filter_, bar, issues, replaceBtn, replace, setFilter: f => { filter = f; }, onUnstable, onDeps, issueText };
})();
