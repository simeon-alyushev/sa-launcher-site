'use strict';
/* Voxlin — окружение: фон-разлом (картинка + туман + парящие кубы), парение элементов, режимы эффектов.
 * Всё считается так, чтобы не мешать лаунчеру: один canvas на ~30 к/с, остановка при скрытом окне и в «Экономии ресурсов»,
 * без блокировок основного потока. Каждый эффект отключается в настройках; системное «уменьшить анимацию» выключает их все. */
Object.assign(LANGS.en.t, {
  themeVoxlin: 'Voxlin', fxTitle: 'Voxlin effects', fxTitleD: 'Turn off anything you don’t need — the launcher works the same without them',
  fxFloat: 'Floating interface', fxFloatD: 'Cards, buttons and icons slowly drift up and down', fxBg: 'Animated background', fxBgD: 'Fog, floating cubes and the slow drift of the rift (Voxlin theme)', fxGlow: 'Neon pulse', fxGlowD: 'Soft pulsing glow on the main buttons and the active tab'
});
Object.assign(LANGS.ru.t, {
  themeVoxlin: 'Voxlin', fxTitle: 'Эффекты Voxlin', fxTitleD: 'Отключай всё, что не нужно: лаунчер работает так же и без них',
  fxFloat: 'Парящий интерфейс', fxFloatD: 'Карточки, кнопки и значки медленно покачиваются вверх-вниз', fxBg: 'Анимация фона', fxBgD: 'Туман, парящие кубы и медленный дрейф разлома (тема Voxlin)', fxGlow: 'Пульсация неона', fxGlowD: 'Мягкое пульсирующее свечение главных кнопок и активной вкладки'
});

const VoxFX = (() => {
  const html = document.documentElement, $id = id => document.getElementById(id);
  const cv = $id('vx-cv'), cx = cv.getContext('2d'), bg = $id('vx-bg');
  const weak = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const rm = matchMedia('(prefers-reduced-motion:reduce)');
  const rnd = (a, b) => a + Math.random() * (b - a);
  let st = {}, raf = 0, last = 0, T = 0, W = 0, H = 0, frags = [], fog = [], sprite = null, mx = 0, my = 0, tx = 0, ty = 0;

  // включён ли эффект: общий переключатель «анимации», системное «меньше движения» и собственный флажок
  const on = k => st.anims !== false && !rm.matches && st[k] !== false;
  const envOn = () => st.theme === 'voxlin';

  // ---------- туман и парящие кубы ----------
  function mkSprite() {
    sprite = document.createElement('canvas'); sprite.width = sprite.height = 128; const g = sprite.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(150,80,255,.55)'); r.addColorStop(.5, 'rgba(90,40,170,.22)'); r.addColorStop(1, 'rgba(60,20,120,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  }
  function make() {
    const n = weak ? 7 : 13;
    frags = Array.from({ length: n }, () => ({ x: rnd(0, 1), y: rnd(0, 1), z: rnd(.25, 1), s: rnd(14, 46), a: [rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28)], w: [rnd(-.25, .25), rnd(-.3, .3), rnd(-.2, .2)], v: rnd(.004, .016) * (Math.random() < .5 ? -1 : 1) }));
    fog = Array.from({ length: weak ? 4 : 7 }, () => ({ x: rnd(0, 1), y: rnd(.35, 1), r: rnd(.28, .55), v: rnd(-.006, .006), p: rnd(0, 6.28), a: rnd(.35, .8) }));
  }
  const V8 = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
  const FACES = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 3, 7, 4]];
  function cube(f) {
    const [ax, ay, az] = f.a, cxs = Math.cos(ax), sxs = Math.sin(ax), cys = Math.cos(ay), sys = Math.sin(ay), czs = Math.cos(az), szs = Math.sin(az);
    const px = f.x * W, py = f.y * H, sc = f.s * (.45 + f.z * .8);
    const P = V8.map(([x, y, z]) => {
      let y1 = y * cxs - z * sxs, z1 = y * sxs + z * cxs, x2 = x * cys + z1 * sys, z2 = -x * sys + z1 * cys, x3 = x2 * czs - y1 * szs, y3 = x2 * szs + y1 * czs;
      const k = 1 / (1 + z2 * .12); return [px + x3 * sc * k, py + y3 * sc * k, z2];
    });
    const al = .12 + f.z * .5;
    const order = FACES.map(fc => [fc, fc.reduce((s, i) => s + P[i][2], 0)]).sort((a, b) => b[1] - a[1]);
    cx.lineWidth = 1;
    for (const [fc] of order) {
      cx.beginPath(); fc.forEach((i, j) => j ? cx.lineTo(P[i][0], P[i][1]) : cx.moveTo(P[i][0], P[i][1])); cx.closePath();
      cx.fillStyle = `rgba(8,4,16,${.55 * al + .15})`; cx.fill(); cx.strokeStyle = `rgba(170,110,255,${al})`; cx.stroke();
    }
  }
  function draw(dt) {
    cx.clearRect(0, 0, W, H);
    cx.globalCompositeOperation = 'lighter';
    for (const g of fog) {
      g.x += g.v * dt; if (g.x < -.3) g.x = 1.3; if (g.x > 1.3) g.x = -.3;
      const R = g.r * Math.max(W, H), al = g.a * (.75 + .25 * Math.sin(T * .25 + g.p));
      cx.globalAlpha = al; cx.drawImage(sprite, g.x * W - R, g.y * H - R * .6, R * 2, R * 1.2);
    }
    cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 1;
    for (const f of frags) {
      f.a[0] += f.w[0] * dt; f.a[1] += f.w[1] * dt; f.a[2] += f.w[2] * dt; f.y -= f.v * dt * .3; if (f.y < -.1) f.y = 1.1; if (f.y > 1.1) f.y = -.1;
      cube(f);
    }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame); const step = 1000 / (weak ? 24 : 30); if (now - last < step) return;
    const dt = Math.min(.1, (now - last) / 1000); last = now; T += dt;
    mx += (tx - mx) * Math.min(1, dt * 2); my += (ty - my) * Math.min(1, dt * 2); bg.style.setProperty('--mx', mx.toFixed(3)); bg.style.setProperty('--my', my.toFixed(3));
    draw(dt);
  }
  function size() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
  function start() { if (raf) return; if (!sprite) mkSprite(); size(); make(); last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; cx.clearRect(0, 0, W, H); }
  const run = () => { if (envOn() && on('fxBg') && !document.hidden) start(); else stop(); };
  addEventListener('resize', () => { if (raf) { size(); make(); } });
  addEventListener('mousemove', e => { tx = e.clientX / innerWidth - .5; ty = e.clientY / innerHeight - .5; }, { passive: true });
  document.addEventListener('visibilitychange', run);
  rm.addEventListener && rm.addEventListener('change', () => apply(st));

  // ---------- парение: у каждого элемента своя фаза, период и размах (≤ 9 px в каждую сторону) ----------
  const FLOAT = '.hero,.grid>.card,.bcard,.mode,.th,.rail .nav,.rail .logo,#view>.top .btn.p,.hero .btn';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function scatter(root) {
    (root || document).querySelectorAll(FLOAT).forEach(e => {
      if (e.hasAttribute('data-vf')) return; const r = e.getBoundingClientRect();
      e.style.setProperty('--fa', clamp(Math.min(r.width, r.height) / 16, 2, 9).toFixed(1) + 'px');
      e.style.setProperty('--fd', rnd(6.5, 12).toFixed(1) + 's'); e.style.setProperty('--fp', '-' + rnd(0, 12).toFixed(1) + 's'); e.setAttribute('data-vf', '');
    });
  }
  let sq = 0; const queue = () => { if (!sq) sq = requestAnimationFrame(() => { sq = 0; scatter(); }); };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });

  let seen = null; const themeChanged = th => { const ch = seen !== null && seen !== th; seen = th; return ch; };
  function apply(s) {
    st = s || st; html.dataset.vx = envOn() ? '1' : '0';
    html.dataset.vxFloat = on('fxFloat') ? 'on' : 'off'; html.dataset.vxGlow = on('fxGlow') ? 'on' : 'off'; html.dataset.vxBg = on('fxBg') ? 'on' : 'off';
    run(); queue();
  }
  return { apply, scatter, themeChanged, on, get running() { return !!raf; }, debug: () => ({ running: !!raf, frags: frags.length, fog: fog.length, floating: document.querySelectorAll('[data-vf]').length }) };
})();
