/* Vox Performance Monitor (интерфейс): вкладка «Производительность». Недоступное значение показывается как «недоступно», а не как 0. */
(function () {
  'use strict';
  const L = () => (S.settings.lang === 'ru' || S.settings.lang === 'uk') ? 'ru' : 'en';
  const TX = {
    ru: { tab: 'Производительность', na: 'недоступно', idle: 'Игра в этой сессии лаунчера не запускалась — измерять нечего. Запустите сборку, и здесь появятся живые данные.', off: 'Монитор выключен в настройках.', ended: 'Игра закрыта — показаны данные последнего запуска.',
      gameCpu: 'CPU игры', gameRam: 'Память игры (RSS)', sysCpu: 'CPU системы', sysRam: 'Память системы', gpu: 'GPU', fps: 'FPS', tps: 'TPS', heap: 'Куча Java', avg: 'среднее', peak: 'пик', of: 'из', alloc: 'выделено',
      noMod: 'нужен мод в игре', noSmi: 'нужен nvidia-smi', note: 'Измеряется только то, что можно измерить без мода: процессор и память игры и системы (и GPU NVIDIA). FPS, TPS и кучу Java без мода в игре измерить нельзя — они честно показаны как «недоступно».', adv: 'Что можно сделать', collecting: 'Собираю первые замеры…',
      a: { ramNearLimit: p => `Игра использует ${p.rss} МБ из выделенных ${p.alloc} МБ — памяти почти не остаётся. Увеличьте выделение в настройках сборки.`, sysRamLow: p => `В системе свободно только ${p.freePct}% памяти — закройте лишние программы.`, cpuHigh: p => `Процессор загружен игрой более чем на ${p.cpu}% — снизьте дальность прорисовки или включите Vox Boost.` } },
    en: { tab: 'Performance', na: 'unavailable', idle: 'The game has not been launched in this launcher session — nothing to measure. Launch a build and live data will appear here.', off: 'The monitor is turned off in settings.', ended: 'The game is closed — showing data from the last run.',
      gameCpu: 'Game CPU', gameRam: 'Game memory (RSS)', sysCpu: 'System CPU', sysRam: 'System memory', gpu: 'GPU', fps: 'FPS', tps: 'TPS', heap: 'Java heap', avg: 'avg', peak: 'peak', of: 'of', alloc: 'allocated',
      noMod: 'needs an in-game mod', noSmi: 'needs nvidia-smi', note: 'Only what can be measured without a mod is measured: CPU and memory of the game and the system (and NVIDIA GPU). FPS, TPS and the Java heap cannot be read without a mod in the game, so they honestly show “unavailable”.', adv: 'What you can do', collecting: 'Collecting the first samples…',
      a: { ramNearLimit: p => `The game uses ${p.rss} MB of ${p.alloc} MB allocated — almost no headroom. Increase the allocation in the instance settings.`, sysRamLow: p => `Only ${p.freePct}% of system memory is free — close other programs.`, cpuHigh: p => `The game keeps the CPU above ${p.cpu}% — lower the render distance or turn on Vox Boost.` } }
  };
  const X = () => TX[L()];
  const snaps = {};                                  // id -> последняя картинка { samples, summary, advice, alive }
  const num = (v, d = 0) => v == null ? null : Number(v).toFixed(d);
  const last = (s, k) => { for (let i = s.length - 1; i >= 0; i--) if (s[i][k] != null) return s[i][k]; return null; };

  function spark(vals, max, color) {
    const W = 220, H = 44, pts = vals.map((v, i) => v == null ? null : [i / Math.max(1, vals.length - 1) * W, H - Math.min(1, v / max) * (H - 4) - 2]);
    // разрывы: где значения нет, линия прерывается (а не падает в ноль)
    let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); pen = true; }
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
  }
  const card = (title, big, sub, chart) => `<div class="card" style="padding:12px 14px;min-width:210px;flex:1"><div class="mu sm">${esc(title)}</div><div style="font-size:22px;font-weight:700;margin:2px 0">${big}</div><div class="mu sm">${sub || '&nbsp;'}</div>${chart || ''}</div>`;
  function body(sn) {
    const x = X(), s = sn.samples, na = `<span class="mu">${esc(x.na)}</span>`;
    if (!s.length) return `<div class="card empty">${esc(x.collecting)}</div>`;
    const sm = sn.summary || {}, ag = (a, u, d = 0) => a ? `${esc(x.avg)} ${num(a.avg, d)}${u} · ${esc(x.peak)} ${num(a.max, d)}${u}` : '';
    const gc = last(s, 'gameCpu'), gr = last(s, 'gameRamMB'), sc = last(s, 'sysCpu'), su = last(s, 'sysRamUsedMB'), st = last(s, 'sysRamTotalMB'), g = last(s, 'gpu'), alloc = sn.allocMB;
    const ramMax = Math.max(alloc || 0, ...s.map(z => z.gameRamMB || 0), 1);
    const cards = [
      card(x.gameCpu, gc == null ? na : num(gc, 0) + '%', ag(sm.gameCpu, '%'), spark(s.map(z => z.gameCpu), 100, 'var(--ac,#6c8cff)')),
      card(x.gameRam, gr == null ? na : num(gr, 0) + ' MB', alloc ? `${esc(x.alloc)}: ${alloc} MB` + (gr != null ? ` (${Math.round(gr / alloc * 100)}%)` : '') : '', spark(s.map(z => z.gameRamMB), ramMax, 'var(--ac,#6c8cff)')),
      card(x.sysCpu, sc == null ? na : num(sc, 0) + '%', ag(sm.sysCpu, '%'), spark(s.map(z => z.sysCpu), 100, '#fbbf24')),
      card(x.sysRam, su == null ? na : `${num(su, 0)} ${esc(x.of)} ${num(st, 0)} MB`, '', spark(s.map(z => z.sysRamUsedMB), st || 1, '#fbbf24')),
      card(x.gpu, g ? num(g.util, 0) + '%' : na, g ? `${esc(g.name)} · ${num(g.memUsedMB, 0)} ${esc(x.of)} ${num(g.memTotalMB, 0)} MB` : esc(x.noSmi), g ? spark(s.map(z => z.gpu ? z.gpu.util : null), 100, '#34d399') : ''),
      card(x.fps, na, esc(x.noMod)), card(x.tps, na, esc(x.noMod)), card(x.heap, na, esc(x.noMod))
    ].join('');
    const adv = sn.advice && sn.advice.length ? `<div class="card" style="margin-top:10px"><b>${esc(x.adv)}</b>${sn.advice.map(a => `<div style="margin-top:6px">• ${esc(x.a[a.code](a))}</div>`).join('')}</div>` : '';
    return `${sn.alive ? '' : `<div class="mu sm" style="margin-bottom:8px">${esc(x.ended)}</div>`}<div class="row wrap" style="gap:10px">${cards}</div>${adv}<p class="mu sm" style="margin-top:12px">${esc(x.note)}</p>`;
  }
  async function render(i) {
    const box = $('#tabc'); if (!box) return;
    if (S.settings.perfMonitor === false) { box.innerHTML = `<div class="card empty">${esc(X().off)}</div>`; return; }
    let sn = null; try { sn = await api('perf:snapshot', i.id); } catch (_) {}
    if (!$('#tabc') || S.tab !== 'perf') return;
    if (!sn) { box.innerHTML = `<div class="card empty">${esc(X().idle)}</div>`; return; }
    snaps[i.id] = sn; box.innerHTML = `<div id="perfbox">${body(sn)}</div>`;
  }
  function onEvent(d) {
    if (!d || !d.id) return; const sn = snaps[d.id] || (snaps[d.id] = { samples: [], summary: null, advice: [], alive: true, allocMB: null });
    if (d.sample) { sn.alive = true; sn.samples.push(d.sample); if (sn.samples.length > 200) sn.samples.shift(); if (d.sample.allocMB) sn.allocMB = d.sample.allocMB; }
    if (d.ended) { sn.alive = false; sn.summary = d.summary || sn.summary; }
    if (S.view === 'inst' && S.tab === 'perf' && S.instId === d.id && $('#perfbox')) { if (d.sample && !d.ended) api('perf:snapshot', d.id).then(n => { if (n && $('#perfbox')) { snaps[d.id] = n; $('#perfbox').innerHTML = body(n); } }).catch(() => {}); else $('#perfbox').innerHTML = body(sn); }
  }
  window.SAPerf = { label: () => X().tab, render, onEvent, body };
})();
