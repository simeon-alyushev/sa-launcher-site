/* Vox Owner: Developer Mode, панель владельца (Vox Owner Panel) и согласие на статистику. Подключается после tools.js.
 *
 * Важно: флаг «владелец» в интерфейсе — только подсказка, что показывать. Реальные права проверяет сервер при КАЖДОМ вызове
 * (UUID подтверждает Mojang, а не лаунчер); если сервер откажет, панель закроется. Ничего не имитируется: данные приходят с сервера,
 * а пока бэкенд не настроен, панель честно говорит об этом. Разделы появляются по мере появления реальных функций (SECTIONS). */
(function () {
  'use strict';
  const ru = () => S.settings.lang === 'ru' || S.settings.lang === 'uk';
  const TX = {
    ru: {
      cfg: 'Конфигурация', cfgD: 'Переименование сборок Vox для всех пользователей. Меняются только название и описание; пустое поле = исходное значение. Изменения доходят до лаунчеров в течение ~30 минут (или при запуске).', cfgSave: 'Опубликовать', cfgSaved: 'Опубликовано', cfgHist: 'История версий', cfgRoll: 'Откатить', cfgRolled: 'Откат выполнен', cfgName: 'Название', cfgDesc: 'Описание', cfgLinks: 'Ссылки', cfgLinksD: 'Только https; discord — discord.gg / discord.com.',
      dc: 'Discord', dcD: 'Отправить объявление в канал через вебхук. Упоминания (@everyone и т. п.) отключены.', dcText: 'Текст объявления (до 1000 символов)', dcSend: 'Отправить', dcSent: 'Отправлено',
      tst: 'Тестовые аккаунты', tstD: 'Офлайн-аккаунт на 4 часа по одноразовому коду. Срок задаёт сервер; после окончания аккаунт удаляется сам. Не больше 10 активных.', tstNick: 'Ник (3–16: латиница, цифры, _)', tstMake: 'Создать', tstCode: 'Код (показывается один раз)', tstCopy: 'Копировать', tstNone: 'Активных нет', tstLeft: 'осталось', tstDel: 'Удалить',
      tstEnter: 'Ввести код тестового аккаунта', tstTitle: 'Тестовый аккаунт', tstNote: 'Код выдаёт владелец Voxlin. Аккаунт офлайн, действует 4 часа и затем удаляется.', tstCodeIn: 'Код XXXX-XXXX-XXXX', tstGo: 'Активировать', tstOk: 'Тестовый аккаунт добавлен', tstTag: 'Тестовый · до', host: 'Сервер',
      panel: 'Панель владельца', dash: 'Обзор', dev: 'Инструменты разработчика', sys: 'Система',
      noAccess: 'Нет доступа', noAccessD: 'Панель доступна только владельцу Voxlin (вход через Microsoft).',
      notCfg: 'Бэкенд не настроен', notCfgD: 'Панель владельца и статистика требуют сервера (Firebase). Пока в package.json → backend.url пусто, эти функции выключены. Инструкция: worker/README.md.',
      users: 'Пользователей (дали согласие)', audits: 'Записей аудита', reload: 'Обновить', loading: 'Загрузка…', backend: 'Бэкенд', project: 'Проект', region: 'Регион', session: 'Сессия',
      ping: 'Проверить связь', pingRes: 'Сервер ответил за', audit: 'Журнал аудита', auditD: 'Последние 50 действий владельца. Токены и секреты в журнал не попадают.', auditNone: 'Записей пока нет',
      devMode: 'Режим разработчика', devModeD: 'Показывает кнопку панели владельца. Сочетание клавиш — Ctrl+Shift+D. Права проверяет сервер, а не этот переключатель.',
      signOut: 'Выйти из режима администратора', signOutD: 'Права отключатся сразу, а сервер отзовёт сессию. Вернуться можно повторным входом через Microsoft.', signedOut: 'Права администратора отключены',
      stats: 'Статистика использования', statsD: 'По умолчанию выключено. Если включить, Voxlin получит ваш ник, UUID, версию лаунчера и время последней активности — только для списка пользователей владельца.',
      adminMode: 'Режим администратора', adminOn: 'Вы вошли как владелец (подтверждено сервером)', bk: 'Сервер Voxlin', bkOn: 'Подключён', bkOff: 'Не настроен', bkSend: 'При входе через Microsoft одноразовый токен Minecraft отправляется на сервер Voxlin, чтобы подтвердить, кто вы (он не сохраняется и не пишется в логи). Ely.by и офлайн-аккаунты на сервер не отправляются.'
    },
    en: {
      cfg: 'Configuration', cfgD: 'Rename Vox builds for everyone. Only name and description change; an empty field means the original. Changes reach launchers within ~30 minutes (or on start).', cfgSave: 'Publish', cfgSaved: 'Published', cfgHist: 'Version history', cfgRoll: 'Roll back', cfgRolled: 'Rolled back', cfgName: 'Name', cfgDesc: 'Description', cfgLinks: 'Links', cfgLinksD: 'https only; discord — discord.gg / discord.com.',
      dc: 'Discord', dcD: 'Post an announcement to the channel via webhook. Mentions (@everyone etc.) are disabled.', dcText: 'Announcement text (up to 1000 characters)', dcSend: 'Send', dcSent: 'Sent',
      tst: 'Test accounts', tstD: 'An offline account for 4 hours via a one-time code. The server sets the time; the account removes itself afterwards. At most 10 active.', tstNick: 'Nickname (3–16: letters, digits, _)', tstMake: 'Create', tstCode: 'Code (shown once)', tstCopy: 'Copy', tstNone: 'No active accounts', tstLeft: 'left', tstDel: 'Delete',
      tstEnter: 'Enter a test account code', tstTitle: 'Test account', tstNote: 'The code is issued by the Vox owner. The account is offline, lasts 4 hours, then is deleted.', tstCodeIn: 'Code XXXX-XXXX-XXXX', tstGo: 'Activate', tstOk: 'Test account added', tstTag: 'Test · until', host: 'Server',
      panel: 'Owner panel', dash: 'Overview', dev: 'Developer tools', sys: 'System',
      noAccess: 'No access', noAccessD: 'The panel is available only to the Voxlin owner (Microsoft sign-in).',
      notCfg: 'Backend is not configured', notCfgD: 'The owner panel and statistics need a server (Cloudflare Worker). Until backend.url is set in package.json, these features are off. Instructions: worker/README.md.',
      users: 'Users (consented)', audits: 'Audit entries', reload: 'Refresh', loading: 'Loading…', backend: 'Backend', project: 'Project', region: 'Region', session: 'Session',
      ping: 'Check connection', pingRes: 'Server replied in', audit: 'Audit log', auditD: 'Last 50 owner actions. Tokens and secrets never appear in the log.', auditNone: 'No entries yet',
      devMode: 'Developer mode', devModeD: 'Shows the owner panel button. Shortcut: Ctrl+Shift+D. Permissions are checked by the server, not by this switch.',
      signOut: 'Leave administrator mode', signOutD: 'Rights are removed at once and the server revokes the session. Sign in with Microsoft again to return.', signedOut: 'Administrator rights removed',
      stats: 'Usage statistics', statsD: 'Off by default. If enabled, Vox receives your nickname, UUID, launcher version and last activity time — only for the owner’s user list.',
      adminMode: 'Administrator mode', adminOn: 'Signed in as owner (confirmed by the server)', bk: 'Vox server', bkOn: 'Connected', bkOff: 'Not configured', bkSend: 'When you sign in with Microsoft, a one-time Minecraft token is sent to the Vox server to confirm who you are (it is not stored or logged). Ely.by and offline accounts are never sent to the server.'
    }
  };
  const X = k => (TX[ru() ? 'ru' : 'en'][k] !== undefined ? TX[ru() ? 'ru' : 'en'][k] : TX.en[k]);
  S.backend = S.backend || { configured: false, signedIn: false, owner: false };
  const ownerOk = () => !!(S.backend && S.backend.owner);              // подсказка интерфейса; сервер проверяет всё сам
  const devOn = () => ownerOk() && S.settings.devMode === true;
  const when = ms => new Date(ms).toLocaleString();

  // ---------- состояние бэкенда ----------
  function onBackend() {
    if (S.view === 'owner' && !(ownerOk() && devOn())) go('home'); else if (S.view === 'owner') { renderRail(); } else renderRail();
    if (S.view === 'settings') viewSettings();
  }
  api('backend:status').then(st => { S.backend = st; onBackend(); }).catch(() => {});
  sa.on((ch, d) => { if (ch === 'backend') { S.backend = d; onBackend(); } });

  // ---------- кнопка в боковой панели (только владелец с включённым режимом разработчика) ----------
  const origRail = window.renderRail;
  window.renderRail = function () {
    origRail.apply(this, arguments);
    const rail = document.querySelector('#rail .rail-in'); if (!rail || !devOn() || rail.querySelector('[data-go="owner"]')) return;
    const b = document.createElement('button'); b.className = 'nav' + (S.view === 'owner' ? ' on' : ''); b.dataset.go = 'owner'; b.title = X('panel'); b.innerHTML = ic('bolt') + `<span class="nl">${esc(X('panel'))}</span>`;
    rail.insertBefore(b, rail.querySelector('[data-acc]'));
  };
  const origView = window.renderView;
  window.renderView = function () { if (S.view === 'owner') return viewOwner(); return origView.apply(this, arguments); };

  // ---------- панель ----------
  // Разделы добавляются сюда по мере появления настоящих функций на сервере
  const SECTIONS = [['dash', 'dash'], ['cfg', 'cfg'], ['dc', 'dc'], ['tst', 'tst'], ['dev', 'dev'], ['sys', 'sys']];
  function viewOwner() {
    if (!ownerOk() || !devOn()) return V(`<div class="hero"><div class="grow"><h1>${esc(X('noAccess'))}</h1><div class="mu">${esc(X('noAccessD'))}</div></div></div>`);
    if (!S.backend.configured) return V(`<h1>${ic('bolt')} ${esc(X('panel'))}</h1><div class="card"><b>${esc(X('notCfg'))}</b><p class="mu sm">${esc(X('notCfgD'))}</p></div>`);
    const tab = S.ownerTab || 'dash';
    V(`<h1>${ic('bolt')} ${esc(X('panel'))}</h1><div class="seg" style="margin:10px 0 14px">${SECTIONS.map(([k, n]) => `<button data-ownt="${k}" class="${tab === k ? 'on' : ''}">${esc(X(n))}</button>`).join('')}</div><div id="ownbody"></div>`);
    TABS[tab] ? TABS[tab]() : TABS.dash();
  }
  const body = () => $('#ownbody');
  const stillHere = tab => S.view === 'owner' && (S.ownerTab || 'dash') === tab && body();
  const srvErr = e => { if (/fbDenied|fbSignedOut|fbConflict|fbInvalid|fbTooMany|fbUnconfigured/.test(String(e && e.message))) { toast(errText(e), 'err'); return; } };
  const errCard = (e, tab) => `<div class="card"><div style="color:#f87171">${esc(errText(e))}</div><div class="foot" style="justify-content:flex-start;margin-top:10px"><button class="btn" data-ownt="${tab}">${esc(X('reload'))}</button></div></div>`;
  const stat = (n, v) => `<div class="card" style="flex:1;min-width:150px"><div class="mu sm">${esc(n)}</div><div style="font-size:28px;font-weight:700">${esc(v)}</div></div>`;

  const TABS = {
    async dash() {
      body().innerHTML = `<div class="mu">${esc(X('loading'))}</div>`;
      try {
        const r = await api('backend:call', { name: 'ownerStats' }); if (!stillHere('dash')) return;
        body().innerHTML = `<div class="row gap wrap">${stat(X('users'), r.users)}${stat(X('audits'), r.audits)}</div>
          <div class="card" style="margin-top:12px"><div class="setrow"><div class="grow">${esc(X('host'))}<small>${esc(S.backend.host)}</small></div></div></div>
          <div class="foot" style="justify-content:flex-start"><button class="btn" data-ownt="dash">${esc(X('reload'))}</button></div>`;
      } catch (e) { srvErr(e); if (stillHere('dash')) body().innerHTML = errCard(e, 'dash'); }
    },

    async cfg() {
      body().innerHTML = `<div class="mu">${esc(X('loading'))}</div>`;
      try {
        const r = await api('backend:call', { name: 'ownerConfig' }); if (!stillHere('cfg')) return;
        const bl = (await api('backend:config')).builds, bv = r.config.builds, lv = r.config.links, cur = bv.value || {}, lk = lv.value || {};
        const hist = (k, c) => c.history.length ? `<div class="mu sm" style="margin-top:10px">${esc(X('cfgHist'))}</div>` + c.history.map(h => `<div class="setrow"><div class="grow">#${h.rev}<small>${esc(when(h.at))}</small></div>${h.rev === c.rev ? '' : `<button class="btn sm" data-owncrb="${k}:${h.rev}">${esc(X('cfgRoll'))}</button>`}</div>`).join('') : '';
        body().innerHTML = `<div class="mu sm" style="margin-bottom:10px">${esc(X('cfgD'))}</div><div class="card" id="owncb" data-rev="${bv.rev}">${bl.map(b => `<div style="display:grid;grid-template-columns:150px 1fr;gap:8px;margin-bottom:10px;align-items:start"><div class="mu sm" style="padding-top:8px">${esc(b.name)}<br><small>${esc(b.id)}</small></div><div style="display:grid;gap:6px"><input data-cbn="${esc(b.id)}" maxlength="40" placeholder="${esc(X('cfgName'))}: ${esc(b.name)}" value="${esc((cur[b.id] || {}).name || '')}"><input data-cbd="${esc(b.id)}" maxlength="400" placeholder="${esc(X('cfgDesc'))}" value="${esc((cur[b.id] || {}).desc || '')}"></div></div>`).join('')}<div class="foot" style="justify-content:flex-start"><button class="btn p" data-owncsave="builds">${esc(X('cfgSave'))}</button></div>${hist('builds', bv)}</div>
          <h2>${esc(X('cfgLinks'))}</h2><div class="mu sm" style="margin-bottom:8px">${esc(X('cfgLinksD'))}</div><div class="card" id="owncl" data-rev="${lv.rev}">${['discord', 'site'].map(k => `<div style="display:grid;grid-template-columns:150px 1fr;gap:8px;margin-bottom:8px"><div class="mu sm" style="padding-top:8px">${k}</div><input data-cl="${k}" maxlength="200" placeholder="https://" value="${esc(lk[k] || '')}"></div>`).join('')}<div class="foot" style="justify-content:flex-start"><button class="btn p" data-owncsave="links">${esc(X('cfgSave'))}</button></div>${hist('links', lv)}</div>`;
      } catch (e) { srvErr(e); if (stillHere('cfg')) body().innerHTML = errCard(e, 'cfg'); }
    },
    dc() {
      body().innerHTML = `<div class="card"><div class="mu sm" style="margin-bottom:8px">${esc(X('dcD'))}</div><textarea id="owndc" maxlength="1000" rows="5" style="width:100%" placeholder="${esc(X('dcText'))}"></textarea><div class="foot" style="justify-content:flex-start"><button class="btn p" data-owndcs>${esc(X('dcSend'))}</button></div></div>`;
    },
    async tst() {
      body().innerHTML = `<div class="mu">${esc(X('loading'))}</div>`;
      try {
        const r = await api('backend:call', { name: 'ownerTestList' }); if (!stillHere('tst')) return;
        const left = ms => { const m = Math.max(0, Math.round((ms - Date.now()) / 60000)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
        body().innerHTML = `<div class="mu sm" style="margin-bottom:10px">${esc(X('tstD'))}</div><div class="card"><div style="display:flex;gap:8px"><input id="owntn" maxlength="16" placeholder="${esc(X('tstNick'))}" autocomplete="off" spellcheck="false" style="flex:1"><button class="btn p" data-owntmk>${esc(X('tstMake'))}</button></div><div id="owntcode"></div></div>
          <div class="card" style="margin-top:12px">${r.accounts.length ? r.accounts.map(a => `<div class="setrow"><div class="grow"><b>${esc(a.nick)}</b><small>${esc(X('tstLeft'))} ${esc(left(a.expiresAt))}</small></div><button class="btn sm bad" data-owntdel="${esc(a.id)}">${esc(X('tstDel'))}</button></div>`).join('') : `<div class="mu">${esc(X('tstNone'))}</div>`}</div>`;
      } catch (e) { srvErr(e); if (stillHere('tst')) body().innerHTML = errCard(e, 'tst'); }
    },
    async dev() {
      body().innerHTML = `<div class="card"><div class="setrow"><div class="grow">${esc(X('ping'))}<small id="ownpr"></small></div><button class="btn sm" data-ownping>${esc(X('ping'))}</button></div>
        <div class="setrow"><div class="grow">${esc(X('session'))}<small>${esc(S.backend.uid || '')}</small></div></div></div>
        <h2>${esc(X('audit'))}</h2><div class="mu sm" style="margin-bottom:8px">${esc(X('auditD'))}</div><div id="ownaud" class="mu">${esc(X('loading'))}</div>`;
      try {
        const r = await api('backend:call', { name: 'ownerAudit' }); if (!stillHere('dev')) return;
        $('#ownaud').innerHTML = r.entries.length ? r.entries.map(a => `<div class="card sm" style="margin-bottom:6px"><b>${esc(a.action)}</b> <span class="mu">${esc(a.target || '')}</span><div class="mu">${esc(when(a.at))} · ${esc(a.actor)}</div>${a.details && Object.keys(a.details).length ? `<div class="mu">${esc(JSON.stringify(a.details))}</div>` : ''}</div>`).join('') : `<div class="mu">${esc(X('auditNone'))}</div>`;
      } catch (e) { srvErr(e); if (stillHere('dev') && $('#ownaud')) $('#ownaud').innerHTML = `<div style="color:#f87171">${esc(errText(e))}</div>`; }
    },
    sys() {
      body().innerHTML = `<div class="card"><div class="setrow"><div class="grow">${esc(X('devMode'))}<small>${esc(X('devModeD'))}</small></div><button class="sw ${devOn() ? 'on' : ''}" data-owndev></button></div>
        <div class="setrow"><div class="grow">${esc(X('signOut'))}<small>${esc(X('signOutD'))}</small></div><button class="btn bad" data-ownout>${esc(X('signOut'))}</button></div></div>`;
    }
  };

  // ---------- Developer Mode: переключение (Ctrl+Shift+D) ----------
  // Не владельцу сочетание ничего не показывает и не говорит: существование панели не раскрывается
  function toggleDev(force) {
    if (!ownerOk()) return;
    const on = typeof force === 'boolean' ? force : !devOn();
    S.settings.devMode = on; api('settings:set', { devMode: on }).catch(() => {});
    if (on) go('owner'); else { if (S.view === 'owner') go('home'); else renderRail(); }
  }

  // ---------- блоки в настройках ----------
  const origSettings = window.viewSettings;
  window.viewSettings = function () {
    origSettings.apply(this, arguments);
    const main = document.querySelector('.setmain'); if (!main || $('#sx-own')) return;
    const b = S.backend; let html = '';
    if (b.configured) html += `<h2 id="sx-own">${esc(X('stats'))}</h2><div class="card"><div class="setrow"><div class="grow">${esc(X('stats'))}<small>${esc(X('statsD'))}</small></div><button class="sw ${S.settings.shareStats === true ? 'on' : ''}" data-ownstats></button></div><div class="mu sm" style="margin-top:8px">${esc(X('bkSend'))}</div></div>`;
    else html += `<h2 id="sx-own">${esc(X('bk'))}</h2><div class="card"><div class="mu sm">${esc(X('bkOff'))}. ${esc(X('notCfgD'))}</div></div>`;
    if (ownerOk()) html += `<h2>${esc(X('adminMode'))}</h2><div class="card"><div class="mu sm" style="margin-bottom:8px">${esc(X('adminOn'))}</div><div class="setrow"><div class="grow">${esc(X('devMode'))}<small>${esc(X('devModeD'))}</small></div><button class="sw ${devOn() ? 'on' : ''}" data-owndev></button></div></div>`;
    main.insertAdjacentHTML('beforeend', html);
  };

  // «О программе»: если сервер Voxlin подключён, честно говорим, что именно на него уходит
  const origAbout = window.viewAbout;
  window.viewAbout = function () {
    origAbout.apply(this, arguments);
    if (!S.backend.configured) return;
    const foot = document.querySelector('#view .foot'); if (foot) foot.insertAdjacentHTML('beforebegin', `<h2>${esc(X('bk'))}</h2><div class="card"><div class="setrow"><div class="grow"><b>${esc(X('bkOn'))}</b><small>${esc(X('bkSend'))}</small></div></div></div>`);
  };

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ownt],[data-ownping],[data-owndev],[data-ownout],[data-ownstats],[data-owncsave],[data-owncrb],[data-owndcs],[data-owntmk],[data-owntcp],[data-owntdel],[data-testcode],[data-testgo]'); if (!b) return; let x;

    if ((x = b.dataset.owncsave)) { const k = x, root = $(k === 'builds' ? '#owncb' : '#owncl'); let value = {};
      if (k === 'builds') for (const i of root.querySelectorAll('[data-cbn]')) { const id = i.dataset.cbn, name = i.value.trim(), desc = (root.querySelector(`[data-cbd="${id}"]`).value || '').trim(); if (name || desc) value[id] = { name, desc }; }
      else for (const i of root.querySelectorAll('[data-cl]')) if (i.value.trim()) value[i.dataset.cl] = i.value.trim();
      b.disabled = true; try { await api('backend:call', { name: 'ownerConfigSet', data: { key: k, value, expectRev: Number(root.dataset.rev) } }); toast(X('cfgSaved'), 'ok'); api('backend:refresh').catch(() => {}); } catch (e2) { toast(errText(e2), 'err'); } b.disabled = false; return TABS.cfg(); }
    if ((x = b.dataset.owncrb)) { const [k, rev] = x.split(':'); try { await api('backend:call', { name: 'ownerConfigRollback', data: { key: k, rev: Number(rev) } }); toast(X('cfgRolled'), 'ok'); api('backend:refresh').catch(() => {}); } catch (e2) { toast(errText(e2), 'err'); } return TABS.cfg(); }
    if (b.hasAttribute('data-owndcs')) { const t0 = $('#owndc').value.trim(); if (!t0) return; b.disabled = true; try { await api('backend:call', { name: 'ownerAnnounce', data: { text: t0 } }); toast(X('dcSent'), 'ok'); $('#owndc').value = ''; } catch (e2) { toast(errText(e2), 'err'); } b.disabled = false; return; }
    if (b.hasAttribute('data-owntmk')) { b.disabled = true; try { const r = await api('backend:call', { name: 'ownerTestCreate', data: { nick: $('#owntn').value.trim() } });
        $('#owntcode').innerHTML = `<div class="card" style="margin-top:10px"><div class="mu sm">${esc(X('tstCode'))}</div><div style="font:700 22px monospace;letter-spacing:2px;margin:6px 0">${esc(r.code)}</div><div class="mu sm">${esc(r.nick)} · ${esc(when(r.expiresAt))}</div><div class="foot" style="justify-content:flex-start"><button class="btn sm" data-owntcp="${esc(r.code)}">${esc(X('tstCopy'))}</button></div></div>`; $('#owntn').value = ''; } catch (e2) { toast(errText(e2), 'err'); } b.disabled = false; return; }
    if ((x = b.dataset.owntcp)) { try { await navigator.clipboard.writeText(x); } catch (_) {} return toast(X('tstCopy'), 'ok'); }
    if ((x = b.dataset.owntdel)) { try { await api('backend:call', { name: 'ownerTestDelete', data: { id: x } }); } catch (e2) { toast(errText(e2), 'err'); } return TABS.tst(); }
    if (b.hasAttribute('data-testcode')) return testModal();
    if (b.hasAttribute('data-testgo')) { b.disabled = true; try { const r = await api('test:redeem', { code: $('#testc').value }); S.accounts = r.accounts; S.settings.selected = r.selected; toast(X('tstOk'), 'ok'); closeModal(); renderRail(); renderView(); } catch (e2) { toast(errText(e2), 'err'); b.disabled = false; } return; }
    if (b.dataset.ownt) { S.ownerTab = b.dataset.ownt; return viewOwner(); }
    if (b.hasAttribute('data-owndev')) return toggleDev();
    if (b.hasAttribute('data-ownstats')) { const on = !(S.settings.shareStats === true); S.settings.shareStats = on; await api('settings:set', { shareStats: on }).catch(() => {}); api('backend:retry').catch(() => {}); return viewSettings(); }
    if (b.hasAttribute('data-ownout')) { try { await api('backend:logout'); } catch (_) {} toast(X('signedOut'), 'ok'); return go('home'); }
    if (b.hasAttribute('data-ownping')) { const t0 = performance.now(); b.disabled = true; try { await api('backend:call', { name: 'ownerPing' }); $('#ownpr').textContent = `${X('pingRes')} ${Math.round(performance.now() - t0)} ms`; } catch (e2) { srvErr(e2); $('#ownpr').textContent = errText(e2); } b.disabled = false; }
  });


  // ---------- тестовый аккаунт: ввод кода, подпись в списке аккаунтов ----------
  function testModal() {
    modal(`<h2>${esc(X('tstTitle'))}</h2><div class="mu sm" style="margin-bottom:12px">${esc(X('tstNote'))}</div><input id="testc" maxlength="20" placeholder="${esc(X('tstCodeIn'))}" autocomplete="off" spellcheck="false" style="width:100%"><div class="foot"><button class="btn" data-close>${esc(t('cancel'))}</button><button class="btn p" data-testgo>${esc(X('tstGo'))}</button></div>`);
    setTimeout(() => { const i = $('#testc'); if (i) i.focus(); }, 50);
  }
  const origAcc = window.accountsHTML;
  window.accountsHTML = function () {
    let h = origAcc.apply(this, arguments);
    for (const a of S.accounts) if (a.p === 'test') h = h.replace(`<b>${esc(a.name)}</b><div class="mu sm">${esc(t('ms'))}</div>`, `<b>${esc(a.name)}</b><div class="mu sm">${esc(X('tstTag'))} ${esc(new Date(a.testUntil).toLocaleTimeString())}</div>`);
    if (S.backend && S.backend.configured) h = h.replace('</button></div><div class="mu sm">', `</button><button class="btn" data-testcode>${esc(X('tstEnter'))}</button></div><div class="mu sm">`);
    return h;
  };
  sa.on((ch, d) => {
    if (ch === 'accounts') { S.accounts = d.accounts; S.settings.selected = d.selected; renderRail(); if (typeof refreshAcc === 'function') refreshAcc(); if (S.view === 'home' || S.view === 'library') renderView(); }
    else if (ch === 'remote') { S.builds = null; if (S.view === 'builds') renderView(); }
  });

  window.SAOwner = { toggleDev, ownerOk, devOn };
})();
