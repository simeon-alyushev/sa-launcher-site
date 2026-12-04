'use strict';
/* Voxlin — переходы: куб при смене страницы и «пересборка реальности» при смене погоды.
 * Рисуется одним canvas поверх интерфейса (pointer-events: none) только пока идёт переход, интерфейс остаётся кликабельным.
 * Повторное действие во время перехода мгновенно доигрывает прошлый. Каждый переход отключается в настройках. */
Object.assign(LANGS.en.t, {
  voxPack: 'Voxlin Pack enabled by default', voxPackD: 'The pack is always installed in every build. When on, it is also enabled in the game (Voxlin logo on the main menu), including in new builds. Nothing else changes', fxCube: '3D cube transitions', fxCubeD: 'Pages blow apart into cube fragments and reassemble', fxWx: 'Weather transition', fxWxD: 'The screen goes dark, breaks into cubes and the new world rebuilds itself', fxGlitch: 'Glitch effects', fxGlitchD: 'Short digital glitches when an animal appears and while the new weather stabilizes',
  fxHud: 'REBUILDING REALITY', fxHudD: 'a short intentional glitch — nothing is wrong'
});
Object.assign(LANGS.ru.t, {
  voxPack: 'Voxlin Pack включён по умолчанию', voxPackD: 'Пак всегда установлен в каждой сборке. Если включено — он ещё и включён в игре (логотип Voxlin на главном экране), в том числе в новых сборках. Остальное не меняется', fxCube: '3D-переходы с кубом', fxCubeD: 'Страницы разлетаются кубическими осколками и собираются заново', fxWx: 'Переход смены погоды', fxWxD: 'Экран темнеет, распадается на кубы, и новый мир собирается заново', fxGlitch: 'Глитч-эффекты', fxGlitchD: 'Короткие цифровые помехи при появлении животного и пока новая погода стабилизируется',
  fxHud: 'ПЕРЕСБОРКА РЕАЛЬНОСТИ', fxHudD: 'короткий намеренный глитч — всё в порядке'
});

(() => {
  const html = document.documentElement, rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, easeOut = t => 1 - Math.pow(1 - t, 3);
  let cv = null, cx = null, cur = null;                       // cur — идущий переход: { stop(), done }

  function surface() {
    if (!cv) { cv = document.createElement('canvas'); cv.id = 'vx-tr'; document.body.append(cv); cx = cv.getContext('2d'); }
    cv.width = innerWidth; cv.height = innerHeight; cv.style.display = 'block'; return cx;
  }
  function release() { if (cv) { cv.style.display = 'none'; cx.clearRect(0, 0, cv.width, cv.height); } }
  // один цикл анимации: draw(ms) → true, пока переход идёт
  function loop(draw, finish) {
    let raf = 0, stopped = false; const t0 = performance.now();
    const t = { done: false, stop() { if (stopped) return; stopped = true; cancelAnimationFrame(raf); finish(); t.done = true; if (cur === t) cur = null; } };
    const step = now => { if (stopped) return; if (draw(now - t0)) raf = requestAnimationFrame(step); else t.stop(); };
    raf = requestAnimationFrame(step); cur = t; return t;
  }
  const settle = () => { if (cur) cur.stop(); };               // доиграть прошлый переход сразу

  // ---------- куб ----------
  const F = 900;                                               // фокус камеры, px
  const FACES = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 3, 7, 4]];
  const CORN = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
  function rot(x, y, z, ax, ay, az) {
    let c = Math.cos(ax), s = Math.sin(ax), y1 = y * c - z * s, z1 = y * s + z * c;
    c = Math.cos(ay); s = Math.sin(ay); const x2 = x * c + z1 * s, z2 = -x * s + z1 * c;
    c = Math.cos(az); s = Math.sin(az); return [x2 * c - y1 * s, x2 * s + y1 * c, z2];
  }
  // брусок (центр p, полуразмеры h, углы a) → экранные грани
  function box(p, h, a, w0, h0) {
    const V = CORN.map(([x, y, z]) => { const r = rot(x * h[0], y * h[1], z * h[2], a[0], a[1], a[2]), Z = p[2] + r[2], k = F / Math.max(80, F + Z); return [w0 + (p[0] + r[0]) * k, h0 + (p[1] + r[1]) * k, Z]; });
    return FACES.map(f => ({ f, z: f.reduce((s, i) => s + V[i][2], 0) / 4, V }));
  }
  function paint(faces, al, fillA) {
    faces.sort((a, b) => b.z - a.z);
    for (const { f, V } of faces) {
      cx.beginPath(); f.forEach((i, j) => j ? cx.lineTo(V[i][0], V[i][1]) : cx.moveTo(V[i][0], V[i][1])); cx.closePath();
      cx.fillStyle = `rgba(9,5,19,${fillA * al})`; cx.fill(); cx.strokeStyle = `rgba(185,125,255,${al})`; cx.lineWidth = 1.3; cx.stroke();
    }
  }
  const glow = (x, y, r, a) => { const g = cx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(170,100,255,${a})`); g.addColorStop(1, 'rgba(120,50,220,0)'); cx.fillStyle = g; cx.fillRect(x - r, y - r, r * 2, r * 2); };

  const T = { IN: 230, EXP: 540, SWAP: 780, ASM: 980, DONE: 1420, END: 1700 };
  function navigate(swap) {
    settle();
    if (!VoxFX.on('fxCube')) return swap();
    const W = innerWidth, H = innerHeight, k = clamp(Math.min(W, H) / 800, .8, 1.4), c = 64 * k, cols = 6, rows = 4;
    const fr = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let l = 0; l < 3; l++) { if (i === 1 && j === 1) continue; fr.push({ p0: [(i - 1) * c, (j - 1) * c, (l - 1) * c] }); }
    fr.length = cols * rows;                                                    // 24 осколков = 24 плитки новой страницы
    fr.forEach((f, n) => { const d = Math.hypot(...f.p0) || 1; f.dir = f.p0.map(v => v / d + rnd(-.35, .35)); f.sp = rnd(650, 1150); f.w = [rnd(-9, 9), rnd(-9, 9), rnd(-7, 7)]; f.tile = [((n % cols) + .5) * W / cols - W / 2, (((n / cols) | 0) + .5) * H / rows - H / 2, 0]; });
    html.classList.add('vx-hide'); let swapped = false;
    const doSwap = () => { if (!swapped) { swapped = true; swap(); } };
    const ctx = surface();
    loop(ms => {
      ctx.clearRect(0, 0, W, H); const mid = [W / 2, H / 2], list = [];
      const g = clamp(ms / T.IN, 0, 1), scale = easeOut(g) * (ms < T.EXP ? 1 : 1);
      const ga = ms * .0034 * (1 + clamp((ms - T.IN) / 400, 0, 1)), gb = .55 + ms * .0021;          // вращение куба перед взрывом
      if (ms >= T.SWAP) doSwap();
      if (ms < T.EXP) {
        const pulse = clamp((ms - T.IN) / (T.EXP - T.IN), 0, 1);
        glow(mid[0], mid[1], 150 * k * scale * (1 + pulse * .8), .16 + pulse * .34);
        for (const f of fr) { const r = rot(f.p0[0], f.p0[1], f.p0[2], gb, ga, 0), sh = pulse > .6 ? (Math.random() - .5) * 5 * pulse : 0; list.push({ p: [r[0] * scale + sh, r[1] * scale + sh, r[2] * scale], h: [c * .47 * scale, c * .47 * scale, c * .47 * scale], a: [gb, ga, 0], al: Math.min(1, g * 1.4), fill: .92 }); }
      } else {
        const te = (ms - T.EXP) / 1000, flight = Math.min(te, (T.ASM - T.EXP) / 1000), drag = (1 - Math.exp(-1.7 * flight)) / 1.7;
        if (ms - T.EXP < 160) glow(mid[0], mid[1], 380 * k, .55 * (1 - (ms - T.EXP) / 160));      // вспышка взрыва
        const q = ms < T.ASM ? 0 : ease(clamp((ms - T.ASM) / (T.DONE - T.ASM), 0, 1));
        const fade = ms < T.DONE ? 1 : 1 - clamp((ms - T.DONE) / (T.END - T.DONE), 0, 1);
        for (const f of fr) {
          if (!f.s0) {                                                    // положение в момент взрыва — отправная точка
            const r = rot(f.p0[0], f.p0[1], f.p0[2], gb, ga, 0); f.s0 = r; f.a0 = [gb, ga, 0];
          }
          const fl = f.s0.map((v, i) => v + f.dir[i] * f.sp * drag * (i === 2 ? .8 : 1)), z = clamp(fl[2], -700, 900);
          const a = f.a0.map((v, i) => v + f.w[i] * flight), tgtA = a.map(v => Math.round(v / 6.2832) * 6.2832);
          if (q > 0 && !f.fz) f.fz = { p: fl.slice(), a: a.slice(), z };
          const base = f.fz || { p: fl, a, z }, p = q ? [base.p[0] + (f.tile[0] - base.p[0]) * q, base.p[1] + (f.tile[1] - base.p[1]) * q, base.z + (0 - base.z) * q] : [fl[0], fl[1], z];
          const aa = q ? base.a.map((v, i) => v + (tgtA[i] - v) * q) : a, s0 = c * .47;
          const h = [s0 + (W / cols / 2 - s0) * q, s0 + (H / rows / 2 - s0) * q, s0 + (1.5 - s0) * q];
          list.push({ p, h, a: aa, al: fade, fill: .92 * (1 - clamp((ms - T.DONE) / (T.END - T.DONE), 0, 1)) + .0 });
        }
      }
      list.sort((a, b) => b.p[2] - a.p[2]);
      for (const o of list) paint(box(o.p, o.h, o.a, mid[0], mid[1]), o.al, o.fill);
      if (ms >= T.DONE - 120) html.classList.remove('vx-hide');                                         // новая страница проявляется под тающими плитками
      return ms < T.END;
    }, () => { doSwap(); html.classList.remove('vx-hide'); release(); });
  }

  // ---------- смена погоды ----------
  const GL = { dark: 650, cells: 1300, hold: 3700 };
  let hud = null;
  function weather(apply) {
    settle();
    if (!VoxFX.on('fxWx')) return apply();
    const W = innerWidth, H = innerHeight, cs = clamp(W / 24, 40, 76), nc = Math.ceil(W / cs), nr = Math.ceil(H / cs), cells = [];
    for (let i = 0; i < nc; i++) for (let j = 0; j < nr; j++) cells.push({ x: i * cs, y: j * cs, ph: rnd(0, 6.28), w: rnd(2.2, 6), gone: GL.dark + rnd(500, GL.cells + 700), tone: Math.random() });
    let applied = false; const doApply = () => { if (!applied) { applied = true; apply(); } };
    const ctx = surface(), glitchOn = VoxFX.on('fxGlitch'), total = GL.dark + GL.cells + 700 + (glitchOn ? GL.hold : 0);
    if (glitchOn) { if (!hud) { hud = document.createElement('div'); hud.id = 'vx-hud'; document.body.append(hud); } hud.innerHTML = `<b>${esc(t('fxHud'))}</b><span>${esc(t('fxHudD'))}</span><i></i>`; }
    loop(ms => {
      ctx.clearRect(0, 0, W, H);
      const dark = clamp(ms / GL.dark, 0, 1);
      if (ms >= GL.dark) { doApply(); ctx.fillStyle = `rgba(0,0,0,${1 - clamp((ms - GL.dark) / 900, 0, 1)})`; ctx.fillRect(0, 0, W, H); }   // чёрный подслой держит экран тёмным, пока кубики не растают
      // 1) экран темнеет, 2) распадается на вращающиеся кубики и тает по клеткам
      for (const q of cells) {
        const life = ms < GL.dark ? 1 : 1 - clamp((ms - q.gone) / 420, 0, 1); if (life <= 0) continue;
        if (ms < GL.dark) continue;
        const th = q.ph + (ms - GL.dark) * q.w * .0016, cw = Math.cos(th), sw = Math.sin(th), fw = cs * Math.abs(cw), sd = cs * .5 * Math.abs(sw), cxm = q.x + cs / 2;
        ctx.globalAlpha = life; ctx.fillStyle = q.tone > .8 ? '#1a0e33' : '#05030a'; ctx.fillRect(cxm - fw / 2, q.y + 1, fw, cs - 2);
        ctx.fillStyle = '#12082a'; ctx.fillRect(cxm + (sw * cw > 0 ? fw / 2 : -fw / 2 - sd), q.y + 3, sd, cs - 6);
        ctx.strokeStyle = `rgba(185,125,255,${.25 + .55 * Math.abs(sw)})`; ctx.lineWidth = 1; ctx.strokeRect(cxm - fw / 2 + .5, q.y + 1.5, fw, cs - 3);
      }
      ctx.globalAlpha = 1;
      if (ms < GL.dark) { ctx.fillStyle = `rgba(0,0,0,${ease(dark)})`; ctx.fillRect(0, 0, W, H); }
      // 3) новая погода «собирается» с помехами, которые стихают
      if (glitchOn && ms > GL.dark + 500) {
        const gs = ms - (GL.dark + 500), gi = clamp(1 - gs / (GL.cells + GL.hold - 300), 0, 1), gq = gi * gi;
        const jx = Math.random() < gq * .7 ? (Math.random() - .5) * 14 * gq : 0;
        html.style.setProperty('--gx', jx.toFixed(1) + 'px'); html.style.setProperty('--gh', ((Math.random() - .5) * 90 * gq).toFixed(0) + 'deg'); html.classList.add('vx-gl');
        const bars = Math.round(gq * 7 * Math.random());
        for (let n = 0; n < bars; n++) { const y = Math.random() * H, h = rnd(2, 30 * gq + 3), pick = Math.random();
          ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = pick < .4 ? `rgba(150,60,255,${.22 * gq + .05})` : pick < .7 ? `rgba(40,220,255,${.16 * gq})` : `rgba(255,60,170,${.14 * gq})`; ctx.fillRect(rnd(-20, 40), y, W + 40, h); ctx.globalCompositeOperation = 'source-over'; }
        for (let n = 0; n < gq * 26; n++) { ctx.fillStyle = `rgba(${Math.random() < .5 ? '180,120,255' : '20,10,40'},${rnd(.25, .7)})`; const s = rnd(6, 34); ctx.fillRect(Math.random() * W, Math.random() * H, s, rnd(2, 9)); }
        if (gq > .05) { ctx.fillStyle = `rgba(0,0,0,${.12 * gq})`; for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1); }
        if (hud) { hud.style.opacity = String(clamp(1 - (gs - 2400) / 1100, 0, 1)); hud.querySelector('i').style.width = Math.round(clamp(gs / (GL.cells + GL.hold - 300), 0, 1) * 100) + '%'; }
      }
      return ms < total;
    }, () => { doApply(); html.classList.remove('vx-gl'); html.style.removeProperty('--gx'); html.style.removeProperty('--gh'); if (hud) hud.style.opacity = '0'; release(); });
  }

  Object.assign(VoxFX, { navigate, weather, settle, get busy() { return !!cur; } });
})();
