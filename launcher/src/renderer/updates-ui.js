/* Vox Update Center (интерфейс): лаунчер, моды во всех сборках, подсказка о новой версии игры. Подключается после perf-ui.js. */
(function () {
  'use strict';
  const L = () => (S.settings.lang === 'ru' || S.settings.lang === 'uk') ? 'ru' : 'en';
  const TX = {
    ru: { title: 'Центр обновлений', check: 'Проверить', checking: 'Проверяю…', launcher: 'Лаунчер', upToDate: 'Установлена последняя версия', newVer: 'Доступна версия', updLauncher: 'Обновить лаунчер', lerr: 'Не удалось проверить', none: 'Модов для обновления нет', modsUp: 'обновлений', nothing: 'Всё актуально', running: 'Игра запущена — закройте её, чтобы обновлять моды', apply: 'Обновить выбранные', working: 'Обновляю…', beta: 'бета/альфа', major: 'новая мажорная версия', newGame: v => `Есть новая версия игры ${v}. Она не ставится сама: откройте сборку → «Обновить», там видно, какие моды её поддерживают.`,
      safe: 'Обновление безопасное: сначала проверяется каждая новая версия, затем вся сборка; если появятся новые проблемы, всё откатится. Старые файлы не удаляются (папка replaced), обновление можно отменить в «Починка и диагностика».', unstableNote: 'Бета и альфа-версии по умолчанию не отмечены: они могут быть нестабильными.',
      done: 'Обновлено', skipped: { unstable: 'пропущено: бета/альфа не разрешена', incompat: 'пропущено: новая версия не подходит к вашей игре' }, rolled: 'Обновление отменено: оно создало бы новые проблемы, моды возвращены как были', err: 'Ошибка', last: 'Проверено', sel: 'выбрано' },
    en: { title: 'Update Center', check: 'Check', checking: 'Checking…', launcher: 'Launcher', upToDate: 'You have the latest version', newVer: 'Version available', updLauncher: 'Update launcher', lerr: 'Could not check', none: 'No mod updates', modsUp: 'updates', nothing: 'Everything is up to date', running: 'The game is running — close it to update mods', apply: 'Update selected', working: 'Updating…', beta: 'beta/alpha', major: 'new major version', newGame: v => `A newer game version ${v} exists. It is not installed automatically: open the instance → “Update” to see which mods support it.`,
      safe: 'Updates are safe: every new version is checked first, then the whole instance; if new problems appear, everything is rolled back. Old files are not deleted (replaced folder) and an update can be undone in “Repair & diagnostics”.', unstableNote: 'Beta and alpha versions are unchecked by default: they may be unstable.',
      done: 'Updated', skipped: { unstable: 'skipped: beta/alpha not allowed', incompat: 'skipped: the new version does not fit your game' }, rolled: 'Update cancelled: it would have created new problems, mods were restored as they were', err: 'Error', last: 'Checked', sel: 'selected' }
  };
  const X = () => TX[L()];
  let data = null, busy = false;
  const count = d => !d ? 0 : (d.launcher && d.launcher.available ? 1 : 0) + d.instances.reduce((n, r) => n + r.updates.filter(u => u.stable).length, 0);

  async function load() {
    if (busy) return; busy = true; if (S.view === 'updates') draw();
    try { data = await api('updates:report'); } catch (e) { data = { error: String(e && e.message || e), launcher: null, instances: [], time: Date.now() }; }
    busy = false; if (S.view === 'updates') draw(); renderRail();
  }
  const verTag = u => `<span class="tag">${esc(u.from || '?')} → ${esc(u.to)}</span>`;
  function card(r) {
    const x = X(); let body;
    if (r.error) body = `<div style="color:#f87171">${esc(x.lerr)}: ${esc(r.error)}</div>`;
    else if (!r.updates.length) body = `<div class="mu sm">${esc(r.loader === 'vanilla' ? '' : x.nothing)}</div>`;
    else body = `<div style="display:grid;gap:4px;margin-top:6px">${r.updates.map(u => `<label class="row sm" style="gap:8px;padding:3px 0"><button type="button" class="sw ${u.stable ? 'on' : ''}" data-upck="${esc(r.id)}|${esc(u.file)}|${u.stable ? 1 : 0}"></button><b>${esc(u.title)}</b>${verTag(u)}${u.stable ? '' : `<span class="tag" style="color:#fbbf24">${esc(x.beta)}</span>`}${u.major ? `<span class="tag" style="color:#fbbf24">${esc(x.major)}</span>` : ''}</label>`).join('')}</div>
      <div class="foot" style="justify-content:flex-start;margin-top:8px"><button class="btn sm p" data-upgo="${esc(r.id)}" ${r.running ? 'disabled' : ''}>${ic('refresh')}${esc(x.apply)}</button>${r.running ? `<span class="mu sm">${esc(x.running)}</span>` : ''}</div>`;
    return `<div class="card" style="padding:12px 14px;margin-bottom:10px"><div class="row" style="gap:8px"><b class="grow">${esc(r.name)}</b><span class="mu sm">${esc(r.mc)} · ${esc(r.loader)}${r.updates.length ? ` · ${r.updates.length} ${esc(x.modsUp)}` : ''}</span></div>${body}${r.newGame ? `<div class="mu sm" style="margin-top:6px">ℹ ${esc(x.newGame(r.newGame))}</div>` : ''}</div>`;
  }
  function draw() {
    const x = X(), d = data, v = $('#view'); if (!v) return;
    const l = d && d.launcher, lt = !d ? '' : !l ? '' : l.error ? `<span style="color:#fbbf24">${esc(x.lerr)}: ${esc(l.error)}</span>` : l.available ? `<b>${esc(x.newVer)} ${esc(l.latest)}</b> <span class="mu">(${esc(l.current)})</span>` : `<span class="mu">${esc(x.upToDate)} (${esc(l.current)})</span>`;
    V(`<div class="top"><h1>${ic('refresh')} ${esc(x.title)}</h1><div class="row" style="gap:8px">${d ? `<span class="mu sm">${esc(x.last)}: ${esc(new Date(d.time).toLocaleTimeString())}</span>` : ''}<button class="btn sm" data-updcheck ${busy ? 'disabled' : ''}>${ic('refresh')}${esc(busy ? x.checking : x.check)}</button></div></div>
      <div class="card" style="padding:12px 14px;margin-bottom:10px"><div class="row" style="gap:10px"><b>${esc(x.launcher)}</b><div class="grow">${lt}</div>${l && l.available ? `<button class="btn sm p" data-updlauncher>${esc(x.updLauncher)}</button>` : ''}</div></div>
      ${d && d.error ? `<div class="card empty">${esc(d.error)}</div>` : d ? d.instances.map(card).join('') : `<div class="card empty">${esc(x.checking)}</div>`}
      <p class="mu sm">${esc(x.safe)}</p><p class="mu sm">${esc(x.unstableNote)}</p>`);
  }
  async function apply(id) {
    const x = X(), boxes = [...document.querySelectorAll(`[data-upck^="${CSS.escape(id)}|"]`)].filter(b => b.classList.contains('on'));
    if (!boxes.length) return; const files = boxes.map(b => b.dataset.upck.split('|')[1]), unstable = boxes.some(b => b.dataset.upck.split('|')[2] === '0');
    const btn = document.querySelector(`[data-upgo="${CSS.escape(id)}"]`); if (btn) { btn.disabled = true; btn.textContent = x.working; }
    try {
      const r = await api('updates:apply', { id, files, allowUnstable: unstable });
      if (r.rolledBack) toast(x.rolled, 'err');
      else { toast(`${x.done}: ${r.updated.length}` + (r.skipped.length ? ` · ${r.skipped.map(s => `${s.title} (${x.skipped[s.reason] || s.reason})`).join('; ')}` : ''), r.updated.length ? 'ok' : ''); }
    } catch (e) { toast(`${x.err}: ${String(e && e.message || e).replace(/^Error: /, '')}`, 'err'); }
    await refresh().catch(() => {}); load();
  }
  const origRail = window.renderRail;
  window.renderRail = function () {
    origRail.apply(this, arguments);
    const rail = document.querySelector('#rail .rail-in'); if (!rail || rail.querySelector('[data-go="updates"]')) return;
    const b = document.createElement('button'); b.className = 'nav q' + (S.view === 'updates' ? ' on' : ''); b.dataset.go = 'updates'; b.title = X().title; b.innerHTML = ic('refresh') + `<span class="nl">${esc(X().title)}</span>`; const n = count(data);
    if (n) b.insertAdjacentHTML('beforeend', `<i class="sdot" style="background:#fbbf24" title="${n}"></i>`);
    const sp = rail.querySelector('.sp'); rail.insertBefore(b, sp || rail.querySelector('[data-acc]'));
  };
  const origView = window.renderView;
  window.renderView = function () { if (S.view === 'updates') { draw(); if (!data && !busy) load(); return; } return origView.apply(this, arguments); };
  document.addEventListener('click', e => {
    const q = s => e.target.closest(s); let b;
    if ((b = q('[data-upck]'))) { b.classList.toggle('on'); return; }
    if ((b = q('[data-upgo]'))) { apply(b.dataset.upgo); return; }
    if (q('[data-updcheck]')) { load(); return; }
    if (q('[data-updlauncher]')) { run(async () => { await api('launcher:update'); }); return; }
  });
  window.SAUpdates = { load, count: () => count(data), draw };
})();
