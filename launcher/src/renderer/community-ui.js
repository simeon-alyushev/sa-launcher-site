/* Vox Community (интерфейс): каталог сборок игроков, установка, публикация своей сборки, жалобы, очередь модерации владельца.
 * Сборка = только список ссылок Modrinth (тип, slug, имя). Установка идёт через тот же мастер/планировщик, что и обычные сборки:
 * совместимость и зависимости проверяются так же, чужие файлы и адреса не скачиваются. Подключается после updates-ui.js. */
(function () {
  'use strict';
  const L = () => (S.settings.lang === 'ru' || S.settings.lang === 'uk') ? 'ru' : 'en';
  const TX = {
    ru: { title: 'Vox Community', sub: 'Сборки игроков: только список модов, ресурспаков и шейдеров с Modrinth. Каждая сборка проходит проверку владельцем.', catalog: 'Каталог', mine: 'Мои сборки', queue: 'Модерация',
      search: 'Поиск по названию или автору', newest: 'Новые', popular: 'Популярные', anyLoader: 'Любой загрузчик', empty: 'Пока ничего нет', more: 'Ещё', publish: 'Опубликовать сборку', notCfg: 'Сервер Voxlin не настроен', notCfgD: 'Каталог появится, когда в package.json указан адрес бэкенда (см. worker/README.md).',
      by: 'автор', dl: 'установок', items: 'элементов', open: 'Открыть', install: 'Установить как новую сборку', report: 'Пожаловаться', del: 'Удалить', close: 'Закрыть', mods: 'Моды', resourcepacks: 'Ресурспаки', shaders: 'Шейдеры',
      checking: 'Проверяю совместимость…', willInstall: 'Будет установлено', unavailable: 'Недоступно для этой версии (пропущено)', missing: 'Не найдено на Modrinth', go: 'Установить', working: 'Устанавливаю…', done: 'Сборка создана',
      reason: 'Причина жалобы', r_spam: 'Спам', r_inappropriate: 'Неприемлемое содержание', r_broken: 'Не работает', r_other: 'Другое', send: 'Отправить', reported: 'Жалоба отправлена', dup: 'Вы уже жаловались на эту сборку',
      pubT: 'Публикация сборки', pubInst: 'Сборка из лаунчера', pubName: 'Название (3–48)', pubDesc: 'Описание (до 300, без ссылок)', pubNote: 'Публикуются только элементы с Modrinth. После отправки сборка ждёт проверки владельцем.', pubOk: 'Отправлено на проверку', pubSkip: 'не с Modrinth, не будет опубликовано',
      signIn: 'Для публикации и жалоб войдите аккаунтом Microsoft (сервер Voxlin должен подтвердить ник)', status: { pending: 'на проверке', approved: 'одобрена', rejected: 'отклонена' }, why: 'Причина',
      approve: 'Одобрить', reject: 'Отклонить', rejWhy: 'Причина отказа (необязательно)', reports: 'жалоб', queueEmpty: 'Очередь пуста', removed: 'Удалено', confirmDel: 'Удалить сборку?', loading: 'Загрузка…', ok: 'Готово', noItems: 'В сборке нет элементов, которые можно опубликовать' },
    en: { title: 'Vox Community', sub: 'Player-made packs: just a list of Modrinth mods, resource packs and shaders. Every pack is reviewed by the owner.', catalog: 'Catalog', mine: 'My packs', queue: 'Moderation',
      search: 'Search by title or author', newest: 'Newest', popular: 'Popular', anyLoader: 'Any loader', empty: 'Nothing here yet', more: 'More', publish: 'Publish a pack', notCfg: 'Vox server is not configured', notCfgD: 'The catalog appears once a backend URL is set in package.json (see worker/README.md).',
      by: 'by', dl: 'installs', items: 'items', open: 'Open', install: 'Install as a new instance', report: 'Report', del: 'Delete', close: 'Close', mods: 'Mods', resourcepacks: 'Resource packs', shaders: 'Shaders',
      checking: 'Checking compatibility…', willInstall: 'Will be installed', unavailable: 'Not available for this version (skipped)', missing: 'Not found on Modrinth', go: 'Install', working: 'Installing…', done: 'Instance created',
      reason: 'Report reason', r_spam: 'Spam', r_inappropriate: 'Inappropriate content', r_broken: 'Does not work', r_other: 'Other', send: 'Send', reported: 'Report sent', dup: 'You already reported this pack',
      pubT: 'Publish a pack', pubInst: 'Instance', pubName: 'Title (3–48)', pubDesc: 'Description (up to 300, no links)', pubNote: 'Only Modrinth items are published. After sending, the pack waits for the owner’s review.', pubOk: 'Sent for review', pubSkip: 'not from Modrinth, will not be published',
      signIn: 'Sign in with a Microsoft account to publish or report (the Vox server must verify your name)', status: { pending: 'in review', approved: 'approved', rejected: 'rejected' }, why: 'Reason',
      approve: 'Approve', reject: 'Reject', rejWhy: 'Rejection reason (optional)', reports: 'reports', queueEmpty: 'Queue is empty', removed: 'Removed', confirmDel: 'Delete this pack?', loading: 'Loading…', ok: 'Done', noItems: 'This instance has nothing that can be published' }
  };
  const X = k => TX[L()][k] !== undefined ? TX[L()][k] : TX.en[k];
  const call = (name, data) => api('backend:call', { name, data });
  const st = { tab: 'cat', q: '', sort: 'new', loader: '', packs: [], more: false, page: 0, busy: false, err: '', mine: null, queue: null };
  const isOwner = () => !!(S.backend && S.backend.owner), signedIn = () => !!(S.backend && S.backend.signedIn);
  const TYPE_K = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaders' };

  const card = p => `<div class="card" style="padding:12px 14px;margin-bottom:10px"><div class="row" style="gap:10px;flex-wrap:wrap"><div class="grow"><b>${esc(p.title)}</b>${p.status && p.status !== 'approved' ? ` <span class="tag">${esc(X('status')[p.status] || p.status)}</span>` : ''}<div class="mu sm">${esc(X('by'))} ${esc(p.author)} · ${esc(p.mcVersion)} · ${esc(p.loader)} · ${p.itemCount} ${esc(X('items'))} · ${p.downloads} ${esc(X('dl'))}</div>${p.desc ? `<div class="sm" style="margin-top:4px">${esc(p.desc)}</div>` : ''}${p.rejectReason ? `<div class="sm" style="color:#f87171;margin-top:4px">${esc(X('why'))}: ${esc(p.rejectReason)}</div>` : ''}</div><button class="btn sm" data-cmopen="${esc(p.id)}">${esc(X('open'))}</button></div></div>`;
  function head() {
    const tabs = [['cat', X('catalog')], ['mine', X('mine')]]; if (isOwner()) tabs.push(['queue', X('queue')]);
    return `<div class="top"><h1>${ic('globe')} ${esc(X('title'))}</h1><div class="row" style="gap:8px"><button class="btn p" data-cmpub>${ic('share')}${esc(X('publish'))}</button></div></div><p class="mu sm">${esc(X('sub'))}</p><div class="seg" style="margin:10px 0 14px">${tabs.map(([k, n]) => `<button data-cmtab="${k}" class="${st.tab === k ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>`;
  }
  function draw() {
    if (S.view !== 'community') return;
    if (!S.backend || !S.backend.configured) return V(`<h1>${ic('globe')} ${esc(X('title'))}</h1><div class="card"><b>${esc(X('notCfg'))}</b><p class="mu sm">${esc(X('notCfgD'))}</p></div>`);
    let body = '';
    if (st.tab === 'cat') body = `<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><input id="cmq" class="grow" maxlength="40" placeholder="${esc(X('search'))}" value="${esc(st.q)}" autocomplete="off" style="min-width:180px">
      <select id="cmld"><option value="">${esc(X('anyLoader'))}</option>${['fabric', 'forge', 'neoforge', 'quilt', 'vanilla'].map(l => `<option value="${l}" ${st.loader === l ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="cmsort"><option value="new" ${st.sort === 'new' ? 'selected' : ''}>${esc(X('newest'))}</option><option value="popular" ${st.sort === 'popular' ? 'selected' : ''}>${esc(X('popular'))}</option></select></div>
      ${st.err ? `<div class="card" style="color:#f87171">${esc(st.err)}</div>` : st.packs.length ? st.packs.map(card).join('') : `<div class="card empty">${esc(st.busy ? X('loading') : X('empty'))}</div>`}${st.more ? `<div class="foot" style="justify-content:center"><button class="btn" data-cmmore>${esc(X('more'))}</button></div>` : ''}`;
    else if (st.tab === 'mine') body = !signedIn() ? `<div class="card empty">${esc(X('signIn'))}</div>` : st.err ? `<div class="card" style="color:#f87171">${esc(st.err)}</div>` : st.mine == null ? `<div class="card empty">${esc(X('loading'))}</div>` : st.mine.length ? st.mine.map(card).join('') : `<div class="card empty">${esc(X('empty'))}</div>`;
    else body = st.err ? `<div class="card" style="color:#f87171">${esc(st.err)}</div>` : st.queue == null ? `<div class="card empty">${esc(X('loading'))}</div>` : st.queue.length ? st.queue.map(queueCard).join('') : `<div class="card empty">${esc(X('queueEmpty'))}</div>`;
    V(head() + `<div id="cmbody">${body}</div>`);
    const q = $('#cmq'); if (q) { q.onkeydown = e => { if (e.key === 'Enter') { st.q = q.value.trim(); loadCat(true); } }; }
    const ld = $('#cmld'), so = $('#cmsort'); if (ld) ld.onchange = () => { st.loader = ld.value; loadCat(true); }; if (so) so.onchange = () => { st.sort = so.value; loadCat(true); };
  }
  const grouped = items => ['mod', 'resourcepack', 'shader'].map(t => { const l = items.filter(i => i.type === t); return l.length ? `<div class="mu sm" style="margin-top:8px">${esc(X(TYPE_K[t]))} (${l.length})</div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${l.map(i => `<span class="tag">${esc(i.name)}</span>`).join('')}</div>` : ''; }).join('');
  const queueCard = p => `<div class="card" style="padding:12px 14px;margin-bottom:10px"><b>${esc(p.title)}</b> <span class="mu sm">${esc(X('by'))} ${esc(p.author)} · ${esc(p.mcVersion)} · ${esc(p.loader)}${p.reports ? ` · <span style="color:#f87171">${p.reports} ${esc(X('reports'))}</span>` : ''}</span>${p.desc ? `<div class="sm" style="margin-top:4px">${esc(p.desc)}</div>` : ''}${grouped(p.items || [])}
    <div class="foot" style="justify-content:flex-start;margin-top:10px;gap:8px"><button class="btn sm p" data-cmappr="${esc(p.id)}">${ic('check')}${esc(X('approve'))}</button><input id="cmrw-${esc(p.id)}" maxlength="120" placeholder="${esc(X('rejWhy'))}" style="flex:1;min-width:120px"><button class="btn sm bad" data-cmrej="${esc(p.id)}">${esc(X('reject'))}</button></div></div>`;

  async function loadCat(reset) {
    if (reset) { st.page = 0; st.packs = []; } st.busy = true; st.err = ''; draw();
    try { const r = await call('communityList', { q: st.q, sort: st.sort, loader: st.loader, page: st.page }); st.packs = st.packs.concat(r.packs || []); st.more = !!r.more; }
    catch (e) { st.err = errText(e); } st.busy = false; draw();
  }
  async function loadMine() { st.err = ''; if (!signedIn()) return draw(); try { st.mine = (await call('communityMine')).packs; } catch (e) { st.err = errText(e); } draw(); }
  async function loadQueue() { st.err = ''; try { st.queue = (await call('ownerCommunityQueue')).packs; } catch (e) { st.err = errText(e); } draw(); }
  function enter() { if (st.tab === 'queue' && !isOwner()) st.tab = 'cat'; draw(); if (st.tab === 'cat' && !st.packs.length && !st.busy) loadCat(true); if (st.tab === 'mine') loadMine(); if (st.tab === 'queue') loadQueue(); }

  async function openPack(id) {
    modal(`<h2>${esc(X('loading'))}</h2>`);
    let p; try { p = (await call('communityGet', { id })).pack; } catch (e) { closeModal(); return toast(errText(e), 'err'); }
    const mineOrOwner = isOwner() || (st.mine || []).some(m => m.id === p.id);
    modal(`<h2>${esc(p.title)}</h2><div class="mu sm">${esc(X('by'))} ${esc(p.author)} · ${esc(p.mcVersion)} · ${esc(p.loader)} · ${p.downloads} ${esc(X('dl'))}</div>${p.desc ? `<p>${esc(p.desc)}</p>` : ''}${grouped(p.items)}
      <div id="cmplan"></div><div class="foot" style="margin-top:14px;gap:8px;flex-wrap:wrap"><button class="btn" data-close>${esc(X('close'))}</button>${p.status === 'approved' ? `<button class="btn" data-cmrp="${esc(p.id)}">${esc(X('report'))}</button>` : ''}${mineOrOwner ? `<button class="btn bad" data-cmdel="${esc(p.id)}">${esc(X('del'))}</button>` : ''}${p.status === 'approved' ? `<button class="btn p" data-cminst="${esc(p.id)}">${ic('download')}${esc(X('install'))}</button>` : ''}</div>`);
    modalPack = p;
  }
  let modalPack = null;
  async function planInstall() {
    const p = modalPack, box = $('#cmplan'); if (!p || !box) return; box.innerHTML = `<div class="mu" style="margin-top:10px">${esc(X('checking'))}</div>`;
    try {
      const rs = await api('community:resolve', { items: p.items }), plan = await api('wizard:plan', { mc: p.mcVersion, loader: p.loader, items: rs.items.map(i => ({ project: i.project })) }), ok = plan.filter(e => e.ok), bad = plan.filter(e => !e.ok);
      box.innerHTML = `<div class="card" style="margin-top:10px"><b>${esc(X('willInstall'))}: ${ok.length}</b>${bad.length ? `<div class="sm" style="color:#fbbf24;margin-top:6px">${esc(X('unavailable'))}: ${esc(bad.map(b => b.title).join(', '))}</div>` : ''}${rs.missing.length ? `<div class="sm" style="color:#fbbf24;margin-top:6px">${esc(X('missing'))}: ${esc(rs.missing.join(', '))}</div>` : ''}<div class="foot" style="justify-content:flex-start;margin-top:8px"><button class="btn p" data-cmgo ${ok.length ? '' : 'disabled'}>${esc(X('go'))}</button></div></div>`;
      modalPack.resolved = rs.items;
    } catch (e) { box.innerHTML = `<div style="color:#f87171;margin-top:10px">${esc(errText(e))}</div>`; }
  }
  async function doInstall(btn) {
    const p = modalPack; if (!p || !p.resolved) return; btn.disabled = true; btn.textContent = X('working');
    try {
      const r = await api('wizard:create', { name: p.title, mc: p.mcVersion, loader: p.loader, loaderVersion: '', items: p.resolved.map(i => ({ project: i.project })) });
      call('communityDownload', { id: p.id }).catch(() => {}); closeModal(); await refresh(); toast(`${X('done')}: ${r.installed}` + (r.failed && r.failed.length ? ` · ${r.failed.length} ✗` : ''), 'ok'); go('library');
    } catch (e) { btn.disabled = false; btn.textContent = X('go'); toast(errText(e), 'err'); }
  }
  function reportModal(id) {
    modal(`<h2>${esc(X('report'))}</h2>${!signedIn() ? `<p class="mu">${esc(X('signIn'))}</p>` : `<label class="mu sm">${esc(X('reason'))}</label><select id="cmrr" style="width:100%;margin:6px 0">${['spam', 'inappropriate', 'broken', 'other'].map(r => `<option value="${r}">${esc(X('r_' + r))}</option>`).join('')}</select>`}<div class="foot"><button class="btn" data-close>${esc(X('close'))}</button>${signedIn() ? `<button class="btn p" data-cmrsend="${esc(id)}">${esc(X('send'))}</button>` : ''}</div>`);
  }
  async function publishModal() {
    if (!signedIn()) return toast(X('signIn'), 'err');
    const list = S.instances || []; if (!list.length) return toast(X('noItems'), 'err');
    modal(`<h2>${esc(X('pubT'))}</h2><label class="mu sm">${esc(X('pubInst'))}</label><select id="cmpi" style="width:100%;margin:6px 0 10px">${list.map(i => `<option value="${esc(i.id)}">${esc(i.name)} · ${esc(i.mc)}</option>`).join('')}</select>
      <label class="mu sm">${esc(X('pubName'))}</label><input id="cmpn" maxlength="48" style="width:100%;margin:6px 0 10px" autocomplete="off"><label class="mu sm">${esc(X('pubDesc'))}</label><textarea id="cmpd" maxlength="300" rows="3" style="width:100%;margin:6px 0"></textarea>
      <div id="cmpx" class="mu sm"></div><p class="mu sm">${esc(X('pubNote'))}</p><div class="foot"><button class="btn" data-close>${esc(X('close'))}</button><button class="btn p" data-cmpsend>${esc(X('send'))}</button></div>`);
    const sync = async () => { const id = $('#cmpi').value; try { const ex = await api('community:export', id); $('#cmpn').value = $('#cmpn').value || ex.name.slice(0, 48); $('#cmpx').textContent = `${ex.items.length} ${X('items')}` + (ex.skipped ? ` · ${ex.skipped} ${X('pubSkip')}` : ''); } catch (e) { $('#cmpx').textContent = errText(e); } };
    $('#cmpi').onchange = () => { $('#cmpn').value = ''; sync(); }; sync();
  }
  async function sendPublish(btn) {
    btn.disabled = true;
    try {
      const ex = await api('community:export', $('#cmpi').value); if (!ex.items.length) throw new Error(X('noItems'));
      await call('communityPublish', { title: $('#cmpn').value, desc: $('#cmpd').value, mcVersion: ex.mcVersion, loader: ex.loader, items: ex.items });
      closeModal(); toast(X('pubOk'), 'ok'); st.mine = null; st.tab = 'mine'; enter();
    } catch (e) { btn.disabled = false; toast(String(e && e.message || e).startsWith('err:') ? errText(e) : String(e.message || e).replace(/^Error: /, ''), 'err'); }
  }

  const origRail = window.renderRail;
  window.renderRail = function () {
    origRail.apply(this, arguments);
    const rail = document.querySelector('#rail .rail-in'); if (!rail || rail.querySelector('[data-go="community"]')) return;
    const b = document.createElement('button'); b.className = 'nav q' + (S.view === 'community' ? ' on' : ''); b.dataset.go = 'community'; b.title = X('title'); b.innerHTML = ic('globe') + `<span class="nl">${esc(X('title'))}</span>`;
    rail.insertBefore(b, rail.querySelector('.sp') || rail.querySelector('[data-acc]'));
  };
  const origView = window.renderView;
  window.renderView = function () { if (S.view === 'community') return enter(); return origView.apply(this, arguments); };
  document.addEventListener('click', e => {
    const q = s => e.target.closest(s); let b;
    if ((b = q('[data-cmtab]'))) { st.tab = b.dataset.cmtab; st.err = ''; if (st.tab === 'mine') st.mine = null; if (st.tab === 'queue') st.queue = null; enter(); return; }
    if ((b = q('[data-cmopen]'))) { openPack(b.dataset.cmopen); return; }
    if (q('[data-cmmore]')) { st.page++; loadCat(false); return; }
    if (q('[data-cmpub]')) { publishModal(); return; }
    if ((b = q('[data-cmpsend]'))) { sendPublish(b); return; }
    if ((b = q('[data-cminst]'))) { planInstall(); b.disabled = true; return; }
    if ((b = q('[data-cmgo]'))) { doInstall(b); return; }
    if ((b = q('[data-cmrp]'))) { reportModal(b.dataset.cmrp); return; }
    if ((b = q('[data-cmrsend]'))) { const id = b.dataset.cmrsend; b.disabled = true; call('communityReport', { id, reason: $('#cmrr').value }).then(r => { closeModal(); toast(r.duplicate ? X('dup') : X('reported'), 'ok'); }).catch(er => { b.disabled = false; toast(errText(er), 'err'); }); return; }
    if ((b = q('[data-cmdel]'))) { const id = b.dataset.cmdel; if (!confirm(X('confirmDel'))) return; call('communityDelete', { id }).then(() => { closeModal(); toast(X('removed'), 'ok'); st.packs = st.packs.filter(p => p.id !== id); st.mine = null; st.queue = null; enter(); }).catch(er => toast(errText(er), 'err')); return; }
    if ((b = q('[data-cmappr]'))) { b.disabled = true; call('ownerCommunityApprove', { id: b.dataset.cmappr }).then(() => { toast(X('ok'), 'ok'); st.queue = null; st.packs = []; loadQueue(); }).catch(er => { b.disabled = false; toast(errText(er), 'err'); }); return; }
    if ((b = q('[data-cmrej]'))) { const id = b.dataset.cmrej, w = document.getElementById('cmrw-' + id); b.disabled = true; call('ownerCommunityReject', { id, reason: w ? w.value : '' }).then(() => { toast(X('ok'), 'ok'); st.queue = null; loadQueue(); }).catch(er => { b.disabled = false; toast(errText(er), 'err'); }); return; }
  });
  window.SACommunity = { draw, X, st };
})();
