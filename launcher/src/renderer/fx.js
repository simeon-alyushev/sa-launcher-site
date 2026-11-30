'use strict';
// Фон за интерфейсом (canvas #fx). Только то, что не живёт на поверхностях:
//   warm  — лёгкое тёплое свечение в углу (без дисков и лучей);
//   night — пиксельное звёздное небо: звёзды (часть мерцает), маленькая луна, изредка падающая звезда.
// Все объекты погоды, накапливающиеся на кнопках/панелях, рисует pane.js. Здесь — один холст, один rAF,
// остановка при скрытом окне, 30 к/с на слабых ПК, полная очистка при stop().
const SAFx = (() => {
  const cv = document.getElementById('fx'), cx = cv.getContext('2d');
  const MODES = ['warm', 'night', 'cold', 'autumn', 'spring'];
  const weak = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const rnd = (a, b) => a + Math.random() * (b - a);
  let snow = [], old = [], stars = [], shoot = null, W = 0, H = 0, raf = 0, T = 0, mode = '', A = 0, tA = 0, step = 1, last = 0, slow = 0, nFr = 0, nextShoot = 0;
  const size = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; cx.imageSmoothingEnabled = true; };
  const release = () => { cv.width = cv.height = 1; W = H = 0; };   // холст без эффекта не держит полноэкранный буфер (несколько МБ)

  function make() {
    const n = Math.round((weak ? 60 : 110) * Math.min(1.5, Math.max(.6, W * H / 1e6 / 1.1)));
    stars = Array.from({ length: n }, () => { const big = Math.random() < .12; return { x: Math.round(rnd(0, W) / 2) * 2, y: Math.round(rnd(0, H * .9) / 2) * 2, s: big ? 4 : 2, tw: Math.random() < .35, p: rnd(0, 6.28), sp: rnd(.6, 1.8), b: rnd(.35, .85) }; });
    shoot = null; nextShoot = rnd(5, 12);
  }
  // Фоновый снегопад за интерфейсом: мелкие пиксельные снежинки двух слоёв глубины (без накопления — оно в pane.js)
  function makeSnow() { const n = Math.round((weak ? 90 : 170) * Math.min(1.5, Math.max(.6, W * H / 1e6 / 1.1))); snow = Array.from({ length: n }, () => { const z = Math.random(); return { x: rnd(0, W), y: rnd(-20, H), z, s: z > .7 ? 4 : 2, v: 22 + z * 48, p: rnd(0, 6.28) }; }); }
  function snowfall(dt) {
    cx.fillStyle = '#fff';
    for (const f of snow) { f.y += f.v * dt; f.x += Math.sin(T * .8 + f.p) * 14 * dt; if (f.y > H + 6) { f.y = -6; f.x = rnd(0, W); } cx.globalAlpha = A * (.3 + .5 * f.z); cx.fillRect(Math.round(f.x / 2) * 2, Math.round(f.y / 2) * 2, f.s, f.s); }
  }

  // ---- Фон тем «Снег / Солнце / Листопад / Дождь» — как в версии 1.7.0 (alpha A — плавное появление/исчезновение) ----
  const R = rnd;
  function makeOld(m) {
    const sm = W < 700, n = m === 'spring' ? (sm ? 60 : 130) : m === 'cold' ? (sm ? 45 : 90) : m === 'autumn' ? (sm ? 18 : 34) : 30;
    old = Array.from({ length: n }, () => ({ x: R(0, W), y: R(-H, H), s: R(.4, 1), p: R(0, 6.28), r: R(0, 6.28), v: Math.random(), k: Math.min(3, Math.floor(Math.random() * 4)), kind: (Math.random() * 4) | 0, ci: (Math.random() * 5) | 0, rot: R(0, 6.28), rv: 0, rv0: 0 })); old.forEach(q => { q.rv = q.rv0 = R(-1, 1); });
  }
  function oldSun(dt) {
    const k = dt * 60;   // шаг в «кадрах по 60 к/с»: скорость не зависит от FPS
    const SUN_R = 48, x = W * .88, y = SUN_R + 12, pu = .5 + .5 * Math.sin(T * .8), M = Math.max(W, H);   // SUN_R — фиксированный радиус диска (диаметр ≈ 96 px), диск целиком в кадре
    const g = cx.createRadialGradient(x, y, 0, x, y, M * .7);
    g.addColorStop(0, `rgba(255,185,60,${.7 + .15 * pu})`); g.addColorStop(.25, `rgba(255,170,60,${.2 + .08 * pu})`); g.addColorStop(1, 'rgba(255,170,60,0)');
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
    cx.save(); cx.translate(x, y); cx.rotate(T * .05); cx.fillStyle = 'rgba(255,170,40,.2)';
    for (let i = 0; i < 12; i++) { cx.rotate(Math.PI / 6); cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(-60, M * 1.2); cx.lineTo(60, M * 1.2); cx.fill(); }
    cx.restore(); const r = SUN_R, d = cx.createRadialGradient(x - r * .3, y - r * .3, r * .1, x, y, r);   // диск насыщенный и с контурной каймой: виден и на светлом фоне
    d.addColorStop(0, '#fff7c6'); d.addColorStop(.55, '#ffcf3f'); d.addColorStop(1, '#ff9a1a');
    cx.beginPath(); cx.arc(x, y, r, 0, 6.28); cx.fillStyle = d; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = 'rgba(214,105,8,.65)'; cx.stroke();
    for (const p of old) { SAField.push(p, dt, .8, 1.6); p.y -= .25 * p.s * k; p.x += Math.sin(T + p.p) * .3 * k; if (p.y < -10) { p.y = H + 10; p.x = R(0, W); } cx.beginPath(); cx.arc(p.x, p.y, 1.5 + p.s * 2, 0, 6.28); cx.fillStyle = `rgba(255,190,70,${.2 + .3 * p.s})`; cx.fill(); }
  }
  function oldFall(m, dt) {
    const k = dt * 60, wind = SAWind.speed(SAWind.now()), boost = SAWind.boost;   // общий ветер: фон и панель дуют синхронно
    for (const p of old) {
      if (m === 'cold') {   // круглые мягкие снежинки трёх размеров: ближние крупнее и быстрее
        const d = p.s; p.y += (.5 + d * 1.1) * k * (1 + boost * .5); p.x += (Math.sin(T + p.p) * 8 + wind * (.25 + d * .6)) * dt; SAField.push(p, dt, 2, 1.1);
        cx.globalAlpha = A * (.35 + .5 * d); SAArt.drawFlake(cx, p.s < .55 ? 0 : p.s < .75 ? 1 : p.s < .9 ? 2 : 3, p.x, p.y);
        if (p.y > H + 10) { p.y = -10; p.x = R(0, W); } else if (p.x > W + 30) p.x = -30; else if (p.x < -30) p.x = W + 30; continue;
      }
      else if (m === 'spring') {
        // капля: скорость по глубине, наклон от общего ветра, след вдоль траектории, плавное проявление у верхнего края
        const vy = (560 + 520 * p.s) * dt, vx = wind * (.5 + p.s * .5) * dt;
        p.y += vy; p.x += vx; SAField.push(p, dt, 2.8, 1.6);
        const fade = Math.min(1, (p.y + 40) / 80), len = (vy / dt) * .032;
        const g = cx.createLinearGradient(p.x, p.y, p.x - vx / vy * len, p.y - len); g.addColorStop(0, `rgba(170,215,255,${(.3 + .3 * p.s) * fade})`); g.addColorStop(1, 'rgba(170,215,255,0)');
        cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x - vx / vy * len, p.y - len); cx.strokeStyle = g; cx.lineWidth = .8 + p.s * .8; cx.lineCap = 'round'; cx.stroke();
      }
      else {   // листья: вращение с переворотом, ветер сносит в сторону
        p.y += (.8 + p.s * 1.2) * k; p.x += (Math.sin(T * 1.2 + p.p) * 24 + wind * 1.1) * dt; p.rot += (p.rv + wind * .01) * dt; p.rv += (p.rv0 - p.rv) * Math.min(1, dt * 1.3); SAField.push(p, dt, 2.2, .9, 1);
        cx.globalAlpha = A * .9; SAArt.drawLeaf(cx, { x: p.x, y: p.y, rot: p.rot, ph: p.p, kind: p.kind, ci: p.ci, size: 26, sc: .55 + p.s * .75 }, T);
      }
      if (p.y > H + 30 || p.x < -40 || p.x > W + 40) { p.y = -30; p.x = R(0, W); }
    }
  }
  function glow() {
    const x = W * .9, y = 0, M = Math.max(W, H), pu = .5 + .5 * Math.sin(T * .6), g = cx.createRadialGradient(x, y, 0, x, y, M * .75);
    g.addColorStop(0, `rgba(255,196,90,${.3 + .06 * pu})`); g.addColorStop(.35, 'rgba(255,170,70,.09)'); g.addColorStop(1, 'rgba(255,170,60,0)');
    cx.fillStyle = g; cx.fillRect(0, 0, W, H);
  }
  function sky(dt, withMoon) {
    for (const s of stars) {
      const a = s.tw ? s.b * (.55 + .45 * Math.sin(T * s.sp + s.p)) : s.b; cx.globalAlpha = A * a; SAArt.star(cx, s.s === 4, s.x, s.y, s.s === 4 ? 1 : .8);
    }
    { const m = SAArt.moon(150); cx.globalAlpha = A * .95; cx.drawImage(m.c, W * .38 - m.w / 2, H * .33 - m.h / 2, m.w, m.h); }
    nextShoot -= dt;
    if (!shoot && nextShoot <= 0) { const x = rnd(W * .2, W * .9), y = rnd(30, H * .35); shoot = { x, y, vx: -rnd(380, 520), vy: rnd(170, 240), t: 0 }; nextShoot = rnd(9, 22); }
    if (shoot) {
      shoot.t += dt; shoot.x += shoot.vx * dt; shoot.y += shoot.vy * dt;
      { const L = 110, nx = shoot.vx, ny = shoot.vy, d = Math.hypot(nx, ny), tx = shoot.x - nx / d * L, ty = shoot.y - ny / d * L, g = cx.createLinearGradient(shoot.x, shoot.y, tx, ty), f = Math.min(1, (1.1 - shoot.t) * 2.2);
        g.addColorStop(0, `rgba(255,255,255,${.95 * f})`); g.addColorStop(1, 'rgba(180,205,255,0)'); cx.globalAlpha = A; cx.strokeStyle = g; cx.lineWidth = 2; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(shoot.x, shoot.y); cx.lineTo(tx, ty); cx.stroke(); }
      if (shoot.t > 1.1 || shoot.x < -20 || shoot.y > H) shoot = null;
    }
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const el = now - last; if (weak && el < 22) return;
    const dt = Math.min(.05, el / 1000); last = now; T += dt; SAField.tick(performance.now());
    if (A !== tA) { A = tA > A ? Math.min(tA, A + dt * step) : Math.max(tA, A - dt * step); if (A <= 0 && tA === 0) return halt(); }
    if (++nFr > 120) { nFr = 0; if (slow > 70) { if (stars.length > 20) stars.length = Math.ceil(stars.length / 2); } slow = 0; } else if (el > (weak ? 55 : 30)) slow++;
    cx.clearRect(0, 0, W, H); cx.globalAlpha = A;
    if (mode === 'warm') oldSun(dt); else if (mode === 'night') sky(dt); else oldFall(mode, dt);
    cx.globalAlpha = 1;
  }
  function halt() { cancelAnimationFrame(raf); raf = 0; cx.clearRect(0, 0, W, H); stars = []; snow = []; old = []; shoot = null; mode = ''; A = tA = 0; release(); }
  function run() { if (!raf && !document.hidden) { last = performance.now(); nFr = slow = 0; raf = requestAnimationFrame(loop); } }
  function start(m, ms = 600) {
    if (!MODES.includes(m) || matchMedia('(prefers-reduced-motion:reduce)').matches) return stop(0);
    if (mode !== m) { halt(); mode = m; size(); if (m === 'night') make(); else makeOld(m); }
    tA = 1; step = ms > 0 ? 1000 / ms : 1e3; if (!ms) A = 1; run();
  }
  function stop(ms = 500) { if (!raf && !mode) return; tA = 0; step = ms > 0 ? 1000 / ms : 1e3; if (!ms) halt(); else run(); }
  // Статичное небо без анимации (режим «Экономия ресурсов»): один кадр, без rAF
  function still(m) {
    if (m !== 'night') return stop(0);
    halt(); mode = m; size(); make(); stars.forEach(s => { s.tw = false; }); cx.clearRect(0, 0, W, H);
    A = 1; tA = 1; T = 0; sky(0, true); cx.globalAlpha = 1; shoot = null;
  }
  release();
  addEventListener('resize', () => { if (!mode) return; size(); if (mode && mode !== 'night') { makeOld(mode); return; } if (mode) { const m = mode, a = A; make(); A = a; if (!raf) { if (m === 'night') { stars.forEach(s => { s.tw = false; }); sky(0, true); cx.globalAlpha = 1; } } } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (mode && tA) run(); });
  return { start, stop, still, MODES, get active() { return !!raf; }, get mode() { return mode; } };
})();
