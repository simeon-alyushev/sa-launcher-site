'use strict';
/* SnowPane для Voxlin — множество мелких пиксельных объектов, живущих на поверхностях интерфейса.
 *
 * Поверхности берутся из DOM (верхние кромки кнопок, карточек, панелей, левой панели) + нижняя граница окна.
 * На них накапливаются снег / вода / песок / листья (карта высот с шагом 2 px), по ним ходят и прыгают лягушки, белки и крабы,
 * а снегоуборщик снимает снег перед собой, довозит до края и ломает снеговиков.
 *
 * Архитектура и производительность:
 *  • один холст на всё окно, один requestAnimationFrame-цикл, расчёт по dt; на слабых ПК — 30 кадров/с и меньше объектов;
 *  • каждый объект — независимый автомат состояний (никто никого не ждёт, никаких промисов в цикле анимации);
 *  • жёсткие лимиты: существ (настройка), частиц, поверхностей; поверхности обновляются раз в 0,4 с и при прокрутке/ресайзе;
 *  • stop() плавно гасит всё и освобождает память; цикл останавливается, когда нечего рисовать или окно скрыто.
 */
const SAPane = (() => {
  const CELL = 2, G = 1000;
  const weak = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const SEL = '.btn,.card,.inst,.hero,.nav,.pill,.search,.item,.rail-in,.modal-box';
  const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[(Math.random() * a.length) | 0], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const TH = {   // параметры накопления по темам
    night: { max: 0, slope: 1, col: ['#fff'], top: null, fall: null },
    cold: { max: 3, slope: 1, col: ['#eaf3fc'], top: '#ffffff', fall: 'flake' },
    spring: { max: 3, slope: 0, col: ['rgba(105,180,250,.82)'], top: 'rgba(185,225,255,.95)', fall: 'drop' },
    warm: { max: 5, slope: 1, col: ['#d4a94f', '#c4943c', '#dcb560'], top: '#ecc975', fall: 'grain' },
    autumn: { max: 5, slope: 2, col: ['#d9732a', '#b7421f', '#e8a62e', '#9a5230'], hi: ['#f0a060', '#e0704a', '#f6cc6a', '#c98a60'], top: null, fall: 'leaf' }
  };
  let cv, cx, W = 0, H = 0, raf = 0, last = 0, acc = 0, theme = '', run = false;
  let A = 0, tA = 0, aStep = 2, leaving = false, doneCb = null, maxEnt = weak ? 8 : 14;
  let surfs = new Map(), list = [], floor = null, ents = [], parts = [], tick = 0, spawnT = 0, plowT = 0, staticT = 0, nextRefresh = 0, dirty = true, frames = 0, slow = 0, nf = 0;
  const caps = () => ({ parts: weak ? 110 : 260, surf: weak ? 50 : 90 });

  // ---------- накопление ----------
  class Acc { constructor(n) { this.n = n; this.h = new Uint8Array(n); this.c = new Uint8Array(n); }
    resize(n) { if (n === this.n) return; const h = new Uint8Array(n), c = new Uint8Array(n); for (let i = 0; i < n; i++) { const j = Math.min(this.n - 1, (i * this.n / n) | 0); h[i] = this.h[j]; c[i] = this.c[j]; } this.n = n; this.h = h; this.c = c; } }
  const P = () => TH[theme] || TH.cold;
  function deposit(s, x, ci) {
    const a = s.acc; if (!a) return; const p = P(); let i = clamp(((x - s.l) / CELL) | 0, 0, a.n - 1);
    if (theme === 'autumn') for (let k = 0; k < 3; k++) { if (i + 1 < a.n && a.h[i + 1] > a.h[i]) i++; else if (i > 0 && a.h[i - 1] > a.h[i]) i--; }   // листья ложатся горкой
    if (a.h[i] >= p.max) { let j = -1; for (let d = 1; d <= 4 && j < 0; d++) { if (i - d >= 0 && a.h[i - d] < p.max) j = i - d; else if (i + d < a.n && a.h[i + d] < p.max) j = i + d; } if (j < 0) return; i = j; }
    a.h[i]++; a.c[i] = ci == null ? (Math.random() * p.col.length) | 0 : ci;
  }
  const colH = (s, x) => { if (!s.acc) return 0; const i = clamp(((x - s.l) / CELL) | 0, 0, s.acc.n - 1); return s.acc.h[i] * CELL; };
  const ground = (s, x) => s.t - colH(s, x);
  // Раз в ~0,12 с: растекание/осыпание, стекание воды с краёв, исчезновение воды внизу окна
  function relax() {
    const p = P(), water = theme === 'spring';
    for (const s of list) { const a = s.acc; if (!a) continue; const h = a.h, c = a.c, n = a.n;
      if (water) {
        for (let k = 0; k < 6; k++) { const i = (Math.random() * (n - 1)) | 0; if (h[i] > h[i + 1] + (h[i] > 1 ? 0 : 1)) { h[i]--; h[i + 1]++; c[i + 1] = c[i]; } else if (h[i + 1] > h[i] + (h[i + 1] > 1 ? 0 : 1)) { h[i + 1]--; h[i]++; } }
        if (s.floor) { for (let k = 0; k < 5; k++) { const i = (Math.random() * n) | 0; if (h[i] && Math.random() < .5) h[i]--; } }
        else {
          for (const i of [0, n - 1]) if (h[i] > 0 && Math.random() < .3) { h[i]--; if (parts.length < caps().parts + 40) parts.push({ t: 'drip', x: i ? s.r + 2 : s.l - 3, y: s.t - h[i] * CELL, vx: i ? 10 : -10, vy: 20, s: 2, src: s }); }   // за кромку: раньше капля рождалась внутри блока и тут же садилась обратно
          // Переполнение: если воды на блоке много (заполнено > 45%), излишек понемногу стекает вниз — чем больше воды, тем быстрее.
          // Часть стока показана ручейками по лицевой стороне блока (они доходят до нижних блоков и подпитывают их).
          let tot = 0; for (let i = 0; i < n; i++) tot += h[i];
          const fill = tot / (n * p.max);
          if (fill > .45) {
            const m = Math.min(20, Math.max(1, Math.round((fill - .45) * n * .07))); let fx = -1;   // сток пропорционален ширине блока
            for (let u = 0; u < m; u++) for (let tr = 0; tr < 5; tr++) { const i = (Math.random() * n) | 0; if (h[i] > 0) { h[i]--; fx = i; break; } }
            if (fx >= 0 && rillN < (weak ? 14 : 30) && parts.length < caps().parts + 40 && Math.random() < .55) { rillN++; parts.push({ t: 'rill', x: s.l + fx * CELL, y: s.t - h[fx] * CELL, vx: rnd(-3, 3), vy: 8, s: 1, src: s }); }
          }
        }
      } else for (let k = 0; k < 10; k++) { const i = (Math.random() * (n - 1)) | 0, d = h[i] - h[i + 1];
        if (d > p.slope + 0) { h[i]--; h[i + 1]++; c[i + 1] = c[i]; } else if (-d > p.slope) { h[i + 1]--; h[i]++; c[i] = c[i + 1]; } }
    }
  }

  // ---------- поверхности ----------
  function refresh() {
    const modal = document.getElementById('modal'), open = modal && !modal.classList.contains('hide'), view = document.getElementById('view'), vr = view ? view.getBoundingClientRect() : { top: 0, bottom: H };
    const seen = new Set(), cap = caps().surf; let n = 0;
    for (const el of (open ? modal : document).querySelectorAll(SEL)) {
      if (n >= cap) break; if (el.closest('#rail')) continue; const r = el.getBoundingClientRect();
      if (r.width < 36 || r.height < 16 || r.top < 50 || r.top > H - 8 || r.right < 0 || r.left > W) continue;
      if (!open && view.contains(el) && (r.top < vr.top + 6 || r.top > vr.bottom - 6)) continue;
      let s = surfs.get(el); if (!s) { s = { el, acc: null, dead: false, cw: -9 }; surfs.set(el, s); }
      // верхняя кромка скруглена: плоская часть начинается после радиуса углов
      if (Math.abs(r.width - s.cw) > 1) { const cs = getComputedStyle(el), m = Math.min(r.width, r.height) / 2; s.rl = Math.min(m, parseFloat(cs.borderTopLeftRadius) || 0); s.rr = Math.min(m, parseFloat(cs.borderTopRightRadius) || 0); s.cw = r.width; }
      const l = r.left + s.rl, rr = r.right - s.rr; if (rr - l < 24) { if (s.acc) { s.dead = true; surfs.delete(el); } continue; }
      s.l = l; s.r = rr; s.t = Math.round(r.top); s.b = r.bottom; s.w = rr - l; s.dead = false; seen.add(el); n++;
      const cells = Math.max(1, Math.ceil(s.w / CELL)); if (!s.acc) { s.acc = new Acc(cells); if (live && P().max) seed(s, .5); } else s.acc.resize(cells);
    }
    for (const [el, s] of surfs) if (!seen.has(el)) { s.dead = true; surfs.delete(el); }
    floor.r = W; floor.t = H; floor.b = H + 40; floor.acc.resize(Math.ceil(W / CELL));
    wet = []; wetTot = 0; for (const s of surfs.values()) if (s.acc) { wetTot += s.w; wet.push({ s, c: wetTot }); }
    list = [...surfs.values(), floor]; dirty = false;
  }
  let live = false, wet = [], wetTot = 0, rillN = 0;
  const pickWet = () => { const r = Math.random() * wetTot; for (const w of wet) if (r <= w.c) return w.s; return null; };
  function seed(s, f = 1) { const p = P(), a = s.acc; for (let k = 0; k < a.n / 40 * f; k++) { const c = (Math.random() * a.n) | 0, len = (rnd(4, 18)) | 0; for (let i = c; i < Math.min(a.n, c + len); i++) { a.h[i] = Math.min(p.max, 1 + ((Math.random() * 2) | 0)); a.c[i] = (Math.random() * p.col.length) | 0; } } }
  const surfAt = (x, y0, y1, skip) => { let best = null, bt = 1e9;
    for (const s of list) { if (s === skip || x < s.l || x > s.r) continue; const g = ground(s, x); if (y0 <= g + 1 && y1 >= g && g < bt) { best = s; bt = g; } } return best; };
  const randSurf = (minW = 60, notFloor = false) => { const c = list.filter(s => (s.floor ? !notFloor : s.w >= minW)); return c.length ? pick(c) : null; };

  // ---------- частицы ----------
  function spawnFall() {
    const t = P().fall, x = rnd(0, W);
    if (t === 'flake') { const k = Math.random() < .42 ? 0 : Math.random() < .55 ? 1 : Math.random() < .7 ? 2 : 3; parts.push({ t, x, y: -6, vy: 20 + k * 11 + rnd(0, 12), ph: rnd(0, 6.3), k, z: .35 + k * .22 }); }
    else if (t === 'drop') { const z = rnd(.55, 1); parts.push({ t, x, y: -8, vy: rnd(420, 560) * (.7 + .3 * z), z, s: 1 }); }
    else if (t === 'grain') parts.push({ t, x: rnd(-40, W), y: rnd(-20, H * .4), vx: rnd(14, 34), vy: rnd(14, 28), s: 2 });
    else parts.push({ t, x, y: -14, vy: rnd(24, 42), ph: rnd(0, 6.3), s: 4, ci: (Math.random() * 5) | 0, kind: (Math.random() * 4) | 0, rot: rnd(0, 6.3), rv: 0, rv0: 0, size: rnd(20, 30), z: rnd(.6, 1) }), parts[parts.length - 1].rv = parts[parts.length - 1].rv0 = rnd(-1.2, 1.2);
  }
  const want = () => !P().fall ? 0 : Math.round((1 + SAWind.boost * (theme === 'cold' ? 1.4 : theme === 'spring' ? .8 : theme === 'autumn' ? .5 : 0)) * (theme === 'spring' ? 100 : theme === 'cold' ? 120 : theme === 'autumn' ? 30 : 46) * (weak ? .55 : 1) * clamp(W * H / 900000, .7, 1.4));
  // Частица, достигшая поверхности/края, возвращается в случайную точку верхних ~3/4 окна (плавно проявляясь),
  // поэтому осадки равномерно достаются и нижним поверхностям, а не только самой верхней карточке.
  function respawn(q) {
    q.x = rnd(-20, W + 20); q.y = rnd(-30, H * .75); q.al = 0; q.ix = q.iy = 0; if (q.t === 'grain') q.x = rnd(-40, W * .7);
    if (q.t === 'drop') { q.y = rnd(-60, H * .6); q.z = rnd(.55, 1); q.vy = rnd(420, 560) * (.7 + .3 * q.z); }
    if (wet.length && Math.random() < .6) { const s = pickWet(); if (s) { q.x = rnd(s.l, s.r); q.y = Math.max(-40, s.t - rnd(16, 150)); } }   // над блоком: нижние кнопки мочит так же, как верхние
  }
  
  function updParts(dt) {
    const lim = caps().parts; let fallers = 0, rn = 0;
    const wind = SAWind.speed(SAWind.now());   // общий ветер (тот же, что у фона и листьев)
    for (let k = parts.length - 1; k >= 0; k--) {
      const q = parts[k]; let y0 = q.y; if (q.t === 'rill') rn++; if (q.al < 1) q.al = Math.min(1, q.al + dt * (q.t === 'drop' ? 7 : 1.5));
      if (q.t === 'flake' || q.t === 'leaf' || q.t === 'grain' || q.t === 'drop') fallers++;
      if (q.t === 'flake') { q.x += (Math.sin(tick * 1.1 + q.ph) * 12 + wind * q.z) * dt; q.y += q.vy * dt * (1 + SAWind.boost * .6); }
      else if (q.t === 'leaf') { q.x += (Math.sin(tick * 1.3 + q.ph) * 30 + wind * 1.15 * q.z) * dt; q.y += (q.vy + Math.sin(tick * 2.2 + q.ph) * 10) * dt; q.rot += (q.rv + wind * .012) * dt; q.rv += (q.rv0 - q.rv) * Math.min(1, dt * 1.3); }
      else if (q.t === 'grain') { q.x += q.vx * dt; q.y += q.vy * dt; }
      else if (q.t === 'drop') { q.x += wind * q.z * .9 * dt; q.y += q.vy * dt; }
      else if (q.t === 'ring') { q.life -= dt; if (q.life <= 0) { parts[k] = parts[parts.length - 1]; parts.pop(); } continue; }
      else if (q.t === 'heart') { q.life -= dt; q.x += (q.vx + Math.sin(tick * 5 + q.ph) * 9) * dt; q.y += q.vy * dt; q.vy *= 1 - dt * .7; if (q.life <= 0) { parts[k] = parts[parts.length - 1]; parts.pop(); } continue; }
      else if (q.t === 'splash') { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 500 * dt; if (q.life <= 0) { parts[k] = parts[parts.length - 1]; parts.pop(); } continue; }
      else { q.x += q.vx * dt; q.vy += (q.t === 'drip' ? 700 : q.t === 'rill' ? 220 : G) * dt; if (q.t === 'rill' && q.vy > 120) q.vy = 120; q.y += q.vy * dt; if (q.fade != null) { q.fade -= dt; if (q.fade <= 0) { parts[k] = parts[parts.length - 1]; parts.pop(); continue; } } }
      if (q.t === 'flake') SAField.push(q, dt, 2.6, 3.2);                                   // курсор раздвигает снег: лёгкая частица долго несёт импульс
      else if (q.t === 'leaf') SAField.push(q, dt, 2, 2.4, 1);                          // лист ещё и закручивается
      else if (q.t === 'drop') { if (SAField.push(q, dt, 3.2, 3) > 120 && parts.length < lim && Math.random() < .22) parts.push({ t: 'splash', x: q.x, y: q.y, vx: (q.ix || 0) * .3 + rnd(-20, 20), vy: rnd(-60, -10), life: .22, s: 1 }); }
      else if (q.t === 'grain') SAField.push(q, dt, 2.4, 3);
      else if (q.t === 'rill' || q.t === 'drip' || q.t === 'chip') SAField.push(q, dt, 2.2, 3.2);      // стекающая вода и снежные кусочки тоже сметаются
      const s = q.t === 'crumb' ? null : q.vy > 0 || q.t !== 'chip' ? surfAt(q.x, y0, q.y, q.src) : null;
      if (s) {
        const dep = q.t === 'drop' ? Math.random() < .65 : q.t === 'flake' ? Math.random() < .95 : true;
        if (dep && !(s.floor && theme === 'spring')) deposit(s, q.x, q.t === 'leaf' ? q.ci : q.t === 'chip' ? 0 : null);
        if (q.t === 'drop' && parts.length < lim) parts.push({ t: 'ring', x: q.x, y: s.t - colH(s, q.x) - .5, life: .42, tot: .42 });
        if (q.t === 'drop' && parts.length < lim) for (let i = 0; i < 2; i++) parts.push({ t: 'splash', x: q.x, y: s.t - colH(s, q.x) - 1, vx: rnd(-26, 26), vy: rnd(-90, -50), life: .26, s: 1 });
        if (q.t === 'flake' || q.t === 'leaf' || q.t === 'grain' || q.t === 'drop') respawn(q);
        else { parts[k] = parts[parts.length - 1]; parts.pop(); }
        continue;
      }
      if (q.y > H + 12 || q.x > W + 60 || q.x < -60) {
        if (q.t === 'flake' || q.t === 'leaf' || q.t === 'grain' || q.t === 'drop') respawn(q);
        else { parts[k] = parts[parts.length - 1]; parts.pop(); }
      }
    }
    rillN = rn;
    if (!leaving) { const w = want(); while (fallers < w && parts.length < lim) { spawnFall(); fallers++; parts[parts.length - 1].y = rnd(-H * .5, H * .3); } }
  }

  // ---------- существа ----------
  function newEnt(type, s, x) {
    const e = { type, x, y: s ? ground(s, x) : 0, vx: 0, vy: 0, surf: s, off: s ? x - s.l : 0, face: Math.random() < .5 ? 1 : -1, st: 'idle', tm: rnd(.2, 1.6), fr: 0, ft: 0, a: 1, life: rnd(50, 120), stat: ['snowman', 'castle', 'acorn'].includes(type), carry: false, load: 0,
      ph: Math.random() * 6, seed: rnd(0, 6.3), bl: rnd(1, 4), pal: (Math.random() * 3) | 0, var: (Math.random() * 3) | 0, look: { x: 0, y: 0 }, react: rnd(0, .5), flee: 0, T: 0, spd: 0, nut: 0, cr: 0, mv: 0, jt: rnd(1.5, 4), run: false, trust: Math.random() < .45, pt: 0, hrt: 0 };
    return e; }
  const limit = () => theme === 'night' ? (maxEnt ? Math.max(1, Math.round(maxEnt * .45)) : 0) : maxEnt;
  function moving() { let n = 0; for (const e of ents) if (!e.stat && e.type !== 'plow') n++; return n; }
  function spawnCreature() {
    const type = ({ spring: 'frog', autumn: 'squirrel', warm: 'crab', night: 'cat' })[theme]; if (!type) return;
    const up = list.filter(o => !o.floor && o.w >= 50 && o.t < H * .78), s = up.length ? pick(up) : randSurf(50); if (!s) return; const x = rnd(s.l + 10, s.r - 10), e = newEnt(type, s, clamp(x, 10, W - 10));
    e.surf = null; e.st = 'air'; e.y = s.t - colH(s, e.x) - rnd(26, 70); e.a = 0; e.fr = 1; e.gl = 0; ents.push(e);
  }
  function spawnStatic() {
    const cnt = t => ents.filter(e => e.type === t).length;
    if (theme === 'cold' && cnt('snowman') < 6) { const s = randSurf(90); if (s) ents.push(newEnt('snowman', s, rnd(s.l + 14, s.r - 14))); }
    if (theme === 'warm' && cnt('castle') < 5) { const s = randSurf(90); if (s) ents.push(newEnt('castle', s, rnd(s.l + 14, s.r - 14))); }
    if (theme === 'autumn' && cnt('acorn') < 6) { const s = randSurf(60); if (s) ents.push(newEnt('acorn', s, rnd(s.l + 8, s.r - 8))); }
  }
  function spawnPlow(onFloor) {
    if (theme !== 'cold' || ents.filter(e => e.type === 'plow').length >= 3) return;
    const top = list.filter(o => !o.floor && o.w >= 160 && o.t < H * .6); plowTop = !plowTop; const s = onFloor || !plowTop || !top.length ? floor : pick(top), dir = Math.random() < .5 ? 1 : -1, e = newEnt('plow', s, dir > 0 ? s.l - 30 : s.r + 30);
    e.face = dir; e.st = 'drive'; e.stat = false; e.life = 1e9; ents.push(e);
  }
  function breakSnowman(e) { for (let i = 0; i < 10; i++) if (parts.length < caps().parts + 20) parts.push({ t: 'chip', x: e.x + rnd(-5, 5), y: e.y - rnd(2, 20), vx: rnd(-70, 70), vy: rnd(-150, -40), s: 2, fade: 3 }); e.dead = true; }
  const hopTo = (e, tx, ty, T) => { e.surf = null; e.st = 'air'; e.vx = (tx - e.x) / T; e.vy = (ty - e.y) / T - .5 * G * T; e.face = tx >= e.x ? 1 : -1; e.fr = 1; };
  // Прыжок лягушки: присела (подготовка) → hopTo (полёт) → приземление → пауза. delay — пауза после приземления
  function frogJump(e, tx, ty, T, prep = .26) { e.jp = { tx, ty, T }; e.st = 'crouch'; e.prep = prep; e.tm = prep; e.cr = 0; e.face = tx >= e.x ? 1 : -1; e.pend = Math.random() < .25 ? rnd(2.5, 5.5) : rnd(1.3, 3.2); }
  function nearSurf(e, maxDx, dy0, dy1) { const c = list.filter(o => o !== e.surf && !o.floor && o.t > 50 && o.r > e.x - maxDx && o.l < e.x + maxDx && o.t - e.y > dy0 && o.t - e.y < dy1); return c.length ? pick(c) : null; }

  // ---------- реакция на курсор (холст не принимает события мыши: курсор читаем на уровне документа, интерфейс не блокируется) ----------
  const mouse = { x: -1e4, y: -1e4, t: -1e9, on: false };
  function react(e, dt) {
    const hy = e.y - (e.type === 'frog' ? 7 : 14), dx = mouse.x - e.x, dy = mouse.y - hy, d = Math.hypot(dx, dy), now = performance.now(), live = mouse.on && now - mouse.t < 4000, moved = mouse.on && now - mouse.t < 700;
    const tx = live && d < 300 ? clamp(dx / 110, -1, 1) * e.face : 0, ty = live && d < 300 ? clamp(dy / 70, -1, 1) : 0, k = Math.min(1, dt * 7);
    e.look.x += (tx - e.look.x) * k; e.look.y += (ty - e.look.y) * k;
    e.react -= dt; if (e.held) return; if (!live || e.react > 0 || e.st === 'air' || e.st === 'climb' || e.st === 'gone' || !e.surf) return;
    const near = Math.abs(dy) < 70;
    if (e.trust && e.type !== 'cat') return;                                           // доверчивые зверьки не убегают от курсора (их можно гладить)
    if (e.type === 'cat') {
      if (e.st === 'sleep') { e.wake = (d < 80 && moved) ? (e.wake || 0) + dt : 0; if (e.wake > 1.1) { e.wake = 0; e.st = 'sit'; e.tm = rnd(2, 4); e.ft = 0; } return; }
      if (!e.trust && d < 42 && near && moved) { e.flee = 1.3; e.face = dx > 0 ? -1 : 1; e.st = 'walk'; e.tm = 1.4; e.react = .6; return; }
      if (d < 220 && e.st !== 'look' && e.st !== 'walk') { e.st = 'look'; e.tm = Math.max(e.tm, rnd(2.5, 5)); e.react = 1; }
    } else if (e.type === 'frog') {
      if (d < 78 && near && moved && e.st === 'idle') { const S = e.surf, tx2 = clamp(e.x - Math.sign(dx || 1) * rnd(30, 52), S.l + 6, S.r - 6); frogJump(e, tx2, ground(S, tx2), .3 + Math.abs(tx2 - e.x) / 400, .14); e.pend = rnd(.8, 1.6); e.react = .9; }
    } else if (e.type === 'squirrel' || e.type === 'crab') {
      if (d < 84 && near && moved && (e.st === 'idle' || e.st === 'walk' || e.st === 'eat')) { e.flee = 1.3; e.face = dx > 0 ? -1 : 1; e.st = 'walk'; e.tm = 1.4; e.goal = null; e.carry = false; e.nut = 0; e.react = .7; if (e.type === 'crab') e.mv = Math.max(e.mv, .5); }
    }
  }
  // Курсор проходит над скоплениями: вода идёт рябью и брызгами, снег/листья/песок разлетаются и потом оседают заново
  let msT = 0;
  function mouseSurf(dt) {
    msT -= dt; if (msT > 0 || !SAField.S.act || leaving) return; msT = .03;
    // Курсор сметает наносы (снег, воду, листья, песок) в радиусе вокруг себя: ближе к курсору — до самой поверхности, дальше — частично.
    // Часть смётого улетает частицами по ходу движения мыши; ничего не остаётся «приклеенным».
    const M = SAField.S, sp = M.sp, R = M.R * (.6 + .4 * Math.min(1, sp / 600)) * (theme === 'spring' ? .8 : 1), lim = caps().parts + 40; let budget = 16;
    for (const s of list) {
      const a = s.acc; if (!a || M.x + R < s.l || M.x - R > s.r || M.y > s.t + R || M.y < s.t - R - 60) continue;
      const i0 = clamp(((M.x - R - s.l) / CELL) | 0, 0, a.n - 1), i1 = clamp(((M.x + R - s.l) / CELL) | 0, 0, a.n - 1);
      for (let i = i0; i <= i1; i++) {
        const h = a.h[i]; if (!h) continue;
        const px = s.l + (i + .5) * CELL, gy = s.t - h * CELL, dx = px - M.x, dy = gy - M.y, d = Math.hypot(dx, dy); if (d > R) continue;
        const f = 1 - d / R, cut = f > .3 ? h : Math.ceil(h * f * 2.5); a.h[i] = h - Math.min(h, cut);
        if (budget > 0 && parts.length < lim && Math.random() < .5) {
          budget--; const vx = M.vx * .45 + (dx / (d || 1)) * 160 + rnd(-70, 70), vy = -rnd(60, 200) - sp * .05 + Math.min(0, dy) * .5;
          if (theme === 'spring') parts.push({ t: 'splash', x: px, y: gy - 2, vx, vy, life: .55, s: 1 });
          else if (theme === 'cold') parts.push({ t: 'chip', x: px, y: gy - 2, vx, vy, s: 2, fade: 1.8 });
          else if (theme === 'autumn') { const lf = { t: 'leaf', x: px, y: gy - 2, vy: rnd(10, 30), ph: rnd(0, 6.3), s: 4, ci: a.c[i] % 5, kind: (Math.random() * 4) | 0, rot: rnd(0, 6.3), rv: 0, rv0: rnd(-1.2, 1.2), size: rnd(18, 26), z: rnd(.6, 1), ix: vx * 1.3, iy: vy * 1.3, al: 1 }; lf.rv = lf.rv0 * 3; parts.push(lf); }
          else if (theme === 'warm') parts.push({ t: 'grain', x: px, y: gy - 2, vx: rnd(14, 34), vy: rnd(14, 28), s: 2, ix: vx * 1.3, iy: vy * 1.3, al: 1 });
        }
        if (theme === 'spring' && Math.random() < .08 && parts.length < lim) parts.push({ t: 'ring', x: px, y: gy - 1, life: .5, tot: .5, big: 1.2 });
      }
    }
  }
  // ---------- «погладить»: водишь курсором по доверчивому зверьку, не зажимая кнопку — он замирает, а над ним поднимаются сердечки (как в Minecraft) ----------
  let mdown = false;
  const HEART = [' XXX XXX ', 'XWWRXRRRX', 'XWRRRRRRX', 'XRRRRRRDX', 'XRRRRRRDX', ' XRRRRDX ', '  XRRRDX  ', '   XRDX   ', '    X    '].map(r => r.padEnd(9, ' ').slice(0, 9));
  let heartSp = null;
  function drawHeart(x, y, al) {
    if (!heartSp) heartSp = SAArt.sprite(18, 18, g => { const col = { X: '#2a0508', R: '#ff1f2d', W: '#ffd9dc', D: '#b50f1c' }; for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) { const ch = HEART[r][c]; if (ch !== ' ') { g.fillStyle = col[ch]; g.fillRect(c * 2, r * 2, 2, 2); } } });
    cx.globalAlpha = al; cx.drawImage(heartSp.c, Math.round(x - 9), Math.round(y - 9), 18, 18);
  }
  function pet(e, dt) {
    if (e.pt > 0) e.pt -= dt; if (e.hrt > 0) e.hrt -= dt;
    if (!e.trust || e.held || mdown || leaving || !e.surf || !mouse.on) return;
    if (['air', 'climb', 'gone', 'crouch', 'land', 'drive'].includes(e.st)) return;
    const w = e.type === 'cat' ? 28 : e.type === 'frog' ? 16 : 20, h = e.type === 'frog' ? 18 : 32, now = performance.now();
    const over = Math.abs(mouse.x - e.x) < w && mouse.y > e.y - h - 4 && mouse.y < e.y + 6, moving = now - mouse.t < 140 && SAField.S.sp > 12;
    if (!(over && moving)) return;
    e.pt = .55; e.flee = 0; e.look.x = 0; e.look.y = -.4;
    if (e.st === 'walk' || e.st === 'stop' || e.st === 'look' || e.st === 'idle' || e.st === 'sit') {
      if (e.type === 'cat') { e.st = 'sit'; e.mv = 0; e.spd = 0; e.tm = Math.max(e.tm, .9); e.bl = -.05; }      // кот сидит с закрытыми глазами
      else { e.st = 'idle'; e.mv = 0; e.spd = 0; e.tm = Math.max(e.tm, .9); }
    } else if (e.st === 'sleep') e.tm = Math.max(e.tm, 3);
    if (e.hrt <= 0 && parts.length < caps().parts + 40) { e.hrt = rnd(.2, .34); parts.push({ t: 'heart', x: e.x + rnd(-9, 9), y: e.y - (e.type === 'frog' ? 16 : 30), vx: rnd(-6, 6), vy: -rnd(28, 44), life: 1.15, tot: 1.15, ph: rnd(0, 6.3) }); }
  }
  function updEnt(e, dt) {
    e.T = tick; e.sq = e.squash || 0; e.run = e.flee > 0; if (e.st !== 'crouch' && e.st !== 'land') e.cr = 0;
    if (!e.stat && e.type !== 'plow') { e.bl -= dt; if (e.bl < -.13) e.bl = rnd(2, 6); if (e.flee > 0) e.flee -= dt; if (!leaving) { react(e, dt); pet(e, dt); } else { e.look.x *= .9; e.look.y *= .9; } }
    if (e.gl !== undefined && e.gl < 9) e.gl += dt;                       // возраст появления — для короткого глитча при материализации
    if (leaving) e.a -= dt * (1 / .45); else if (e.a < 1 && e.st !== 'gone') e.a = Math.min(1, e.a + dt * 3);
    if (e.a <= 0 && (leaving || e.st === 'gone')) { e.dead = true; return; }
    if (!e.stat && e.type !== 'plow' && !leaving) { e.life -= dt; if (e.life <= 0) e.st = 'gone', e.a -= dt * 2; }
    if (e.held) { const k = Math.min(1, dt * 22), tx = mouse.x, ty = mouse.y + 14; e.vx = (tx - e.x) / Math.max(dt, .001); e.vy = (ty - e.y) / Math.max(dt, .001); e.x += (tx - e.x) * k; e.y += (ty - e.y) * k; e.hvx += (e.vx - e.hvx) * Math.min(1, dt * 12); e.hvy += (e.vy - e.hvy) * Math.min(1, dt * 12);
      e.tilt += (clamp(e.hvx / 900, -.5, .5) - e.tilt) * Math.min(1, dt * 9); e.ph += dt * 13; e.face = Math.abs(e.hvx) > 60 ? (e.hvx > 0 ? 1 : -1) : e.face; e.a = 1; e.life = Math.max(e.life, 20); e.spd = 20; return; }
    if (e.surf && e.surf.dead) { e.surf = null; if (e.stat) { e.dead = true; return; } e.vx = e.vy = 0; if (e.type === 'plow') { e.surf = floor; e.off = clamp(e.x, -40, W + 40); e.st = 'drive'; } else { e.st = 'gone'; e.life = 0; spawnT = Math.min(spawnT, .15); } }   // вкладка сменилась: существо растворяется и появляется выше на новой поверхности
    if (e.surf) { e.x = e.surf.l + e.off; e.y = ground(e.surf, e.x); }
    if (e.st === 'air') {
      const y0 = e.y; e.x += e.vx * dt; e.y += e.vy * dt; e.vy += G * dt;
      if (e.vy > 0) { const s = surfAt(e.x, y0, e.y); if (s) { e.surf = s; e.off = e.x - s.l; e.y = ground(s, e.x); e.st = 'idle'; e.vx = e.vy = 0; e.fr = 0; e.tm = e.pend != null ? e.pend : rnd(.3, 1.4); e.pend = null; if (e.type === 'frog') { e.st = 'land'; e.tm = .24; e.after = e.pend; e.pend = null; } else if (e.type === 'squirrel' && e.jmp) { e.jmp = false; e.st = 'land'; e.tm = .2; } } }
      if (e.y > H + 60 || e.x < -80 || e.x > W + 80) e.dead = true; return;
    }
    if (e.stat || e.st === 'gone') { return; }
    if (e.type === 'plow') return plowStep(e, dt);
    if (e.type === 'frog') {
      e.fr = 0;
      if (e.st === 'crouch') { e.tm -= dt; e.cr = clamp(1 - e.tm / e.prep, 0, 1); if (e.tm <= 0) { const j = e.jp; e.cr = 0; hopTo(e, j.tx, j.ty, j.T); } return; }      // подготовка: присела
      if (e.st === 'land') { e.tm -= dt; e.cr = clamp(e.tm / .24, 0, 1) * .85; if (e.tm <= 0) { e.cr = 0; e.st = 'idle'; e.tm = e.after != null ? e.after : rnd(1.3, 3.2); e.after = null; } return; }   // приземление и пауза
      e.tm -= dt;
      if (e.tm <= 0 && e.surf) { const S = e.surf, r = Math.random(); let tx, ty;
        if (r < .25) { const o = nearSurf(e, 130, -70, 100); if (o) { tx = clamp(e.x + rnd(-40, 40), o.l + 6, o.r - 6); ty = ground(o, tx); frogJump(e, tx, ty, .42 + Math.abs(tx - e.x) / 450, .3); return; } }
        if (r < .5) e.face *= -1; tx = e.x + e.face * rnd(14, 38); if (tx < S.l + 6 || tx > S.r - 6) { e.face *= -1; tx = clamp(e.x + e.face * rnd(14, 38), S.l + 6, S.r - 6); }
        frogJump(e, tx, ground(S, tx), .3 + Math.abs(tx - e.x) / 400); }
      return; }
    if (e.type === 'cat') return cat(e, dt);
    if (e.type === 'squirrel' || e.type === 'crab') return walker(e, dt);
  }

  // Кошка: независимый автомат состояний. Кадры: 0/1 шаг, 2/3 сидит (хвост), 4/5 смотрит вверх, 6 моргнула, 7/8 спит
  function catNext(e) {
    const r = Math.random(), S = e.surf, canSleep = S && S.w >= 70, was = e.st;
    if (r < .38) { e.st = 'walk'; e.tm = rnd(2.5, 7); if (Math.random() < .4) e.face *= -1; }
    else if (r < .6) { e.st = 'sit'; e.tm = rnd(2, 6); }
    else if (r < .82 || !canSleep) { e.st = 'look'; e.tm = rnd(4, 10); }
    else { e.st = 'sleep'; e.tm = rnd(10, 24); }
    e.ft = 0; e.bl = rnd(1.5, 5);
    if (was === 'walk' && e.st !== 'walk' && e.mv > .1) { e.next = e.st; e.tmNext = e.tm; e.st = 'stop'; e.tm = 1; }      // не обрывать шаг: сначала замедление
  }
  function cat(e, dt) {
    const S = e.surf; if (!S) return;
    if (e.st === 'stop') {                                                                       // замедление до остановки: ноги ещё идут, ритм подстраивается под скорость
      e.mv = Math.max(0, e.mv - dt * 3); const cs = (e.flee > 0 ? 72 : 22) * e.mv; e.spd = Math.max(cs, 1); e.off = clamp(e.off + e.face * cs * dt, 8, S.w - 8); e.ph += cs * dt * SAArt.catRate(e.flee > 0);
      if (e.mv <= .03) { e.mv = 0; e.st = e.next || 'sit'; e.tm = e.tmNext || 2; e.next = null; e.spd = 0; } return;
    }
    if (e.st !== 'walk') e.mv = 0;
    e.tm -= dt; e.ft += dt;
    if (e.st === 'walk') {
      e.mv = Math.min(1, e.mv + dt * 3); const cs = (e.flee > 0 ? 72 : 22) * e.mv; e.spd = Math.max(cs, 1); e.off += e.face * cs * dt; e.ph += cs * dt * SAArt.catRate(e.flee > 0);   // скорость плавно набирается; ритм ног привязан к скорости (стопа в опоре не скользит) if (e.ft > .16) { e.ft = 0; e.fr ^= 1; }
      const x = S.l + e.off;
      if (x < S.l + 8 || x > S.r - 8) { const dir = x < S.l + 8 ? -1 : 1, edge = dir > 0 ? S.r : S.l; e.off = clamp(e.off, 8, S.w - 8);
        const o = nearSurf(e, 90, -110, 110); if (o && Math.random() < .55) { const tx = clamp(edge + dir * 30, o.l + 8, o.r - 8); hopTo(e, tx, ground(o, tx), .5 + Math.abs(ground(o, tx) - e.y) / 500); e.pend = rnd(1, 3); return; }
        e.face = -dir; }
      if (e.tm <= 0) catNext(e); return;
    }
    if (e.st === 'idle') { e.st = 'sit'; e.tm = e.tm > 0 ? e.tm : rnd(1, 3); }
    const al = Math.floor(tick / (e.st === 'sleep' ? 1.3 : .8) + e.ph) & 1;
    if (e.st === 'sleep') e.fr = 7 + al;
    else { e.fr = (e.st === 'look' ? 4 : 2) + al; e.bl -= dt; if (e.bl < 0) { e.fr = 6; if (e.bl < -.14) e.bl = rnd(2, 6.5); } }
    if (e.tm <= 0) catNext(e);
  }
  function walker(e, dt) {
    const S = e.surf; if (!S) return; const sq = e.type === 'squirrel', spd = (sq ? 38 : 24) * (e.flee > 0 ? 2.6 : 1); e.spd = spd;
    if (e.st === 'climb') { e.ph += dt * 7; e.cl.y -= 34 * dt; e.y = e.cl.y; e.x = e.cl.x; if (e.y <= e.cl.top) { const C = e.cl.to; e.surf = C; e.off = clamp(e.x - C.l + e.face * 10, 6, C.w - 6); e.st = 'idle'; e.cl = null; e.tm = rnd(.3, 1); } return; }
    if (e.st === 'crouch') {                                                                // подготовка к прыжку: присела, хвост опустился
      e.tm -= dt; e.cr = clamp(1 - e.tm / e.prep, 0, 1); e.spd = 0;
      if (e.tm <= 0) { e.cr = 0; e.surf = null; e.st = 'air'; e.jmp = true; e.vx = e.face * rnd(75, 115); e.vy = -rnd(170, 225); e.pend = null; }
      return; }
    if (e.st === 'land') {                                                                  // приземление: сгиб тела, затем обычное поведение
      e.tm -= dt; e.cr = clamp(e.tm / .2, 0, 1) * .9; e.spd = 14;
      if (e.tm <= 0) { e.cr = 0; e.st = 'walk'; e.tm = rnd(1.5, 4); e.jt = rnd(3, 7); } return; }
    if (!sq && e.st === 'idle' && e.mv > .03) { e.mv -= dt * 3.5; const vv = spd * e.mv; e.off = clamp(e.off + e.face * vv * dt, 5, S.w - 5); e.ph += vv * dt * SAArt.crabRate(); e.spd = vv; } else if (!sq && e.st === 'idle') e.mv = 0;
    if (e.st === 'eat') {                                                                  // сидит столбиком и грызёт орех: орех уменьшается, летят крошки
      e.tm -= dt; e.nut = clamp(e.tm / (e.eatTot || 4), 0, 1); e.crT = (e.crT || 0) - dt;
      if (e.crT <= 0 && parts.length < caps().parts + 30) { e.crT = rnd(.22, .55); parts.push({ t: 'crumb', x: e.x + e.face * 8, y: e.y - 19, vx: e.face * rnd(-6, 22), vy: rnd(-40, -10), s: 1, fade: .7 }); }
      if (e.tm <= 0) { e.carry = false; e.nut = 0; e.st = 'idle'; e.tm = rnd(.4, 1.2); } return; }
    if (e.st === 'idle') { e.tm -= dt; e.fr = sq ? 2 : (Math.floor(tick * 2) % 2); if (e.tm <= 0) { e.st = 'walk'; e.tm = rnd(2, 6); if (Math.random() < .35) e.face *= -1;
      if (sq && !e.carry) { const a = ents.find(o => o.type === 'acorn' && !o.dead && o.surf === S && Math.abs(o.x - e.x) < 140); if (a && Math.random() < .7) { e.goal = a; e.face = a.x > e.x ? 1 : -1; } } } return; }
    // ходьба
    let vv = spd; if (!sq) { e.mv += (1 - e.mv) * Math.min(1, dt * 4); vv = spd * e.mv; e.spd = vv; }   // краб разгоняется плавно; стопы в опоре идут назад со скоростью тела
    e.off += e.face * vv * dt; e.ph += sq ? spd * dt / 5.2 : vv * dt * SAArt.crabRate(); e.ft += dt; if (e.ft > (sq ? .11 : .09)) { e.ft = 0; e.fr = e.fr === 0 ? 1 : 0; } if (sq && e.fr > 1) e.fr = 0;
    e.tm -= dt;
    if (sq && !e.goal) { e.jt = (e.jt == null ? rnd(2, 5) : e.jt) - dt;                      // время от времени — прыжок
      if (e.jt <= 0) { const x0 = S.l + e.off, room = e.face > 0 ? S.r - x0 : x0 - S.l; if (room > 70 && !e.carry) { e.st = 'crouch'; e.prep = .22; e.tm = .22; e.cr = 0; e.jt = rnd(3, 7); return; } e.jt = 1; } }
    if (e.goal) { if (e.goal.dead) e.goal = null; else if (Math.abs(e.goal.x - (S.l + e.off)) < 7) { e.goal.dead = true; e.goal = null; e.carry = true; e.st = 'eat'; e.tm = e.eatTot = rnd(4.5, 7.5); e.nut = 1; return; } }
    else if (e.tm <= 0) { e.st = 'idle'; e.tm = rnd(.7, 2.6); return; }
    const x = S.l + e.off;
    if (x < S.l + 5 || x > S.r - 5) {
      const dir = x < S.l + 5 ? -1 : 1, edge = dir > 0 ? S.r : S.l; e.off = clamp(e.off, 5, S.w - 5);
      if (sq) { const C = list.find(o => !o.floor && o !== S && o.t < S.t - 12 && o.t > S.t - 130 && S.t <= o.b + 4 && (dir > 0 ? Math.abs(o.l - edge) < 22 : Math.abs(o.r - edge) < 22)); if (C && Math.random() < .6) { e.st = 'climb'; e.face = dir; e.cl = { x: dir > 0 ? C.l - 3 : C.r + 3, y: e.y, top: C.t, to: C }; e.fr = 0; return; } }
      const o = nearSurf(e, 70, -26, 90); if (o && Math.random() < (sq ? .5 : .3)) { const tx = clamp(edge + dir * 26, o.l + 6, o.r - 6); hopTo(e, tx, ground(o, tx), .45); return; }
      e.face = -dir; if (!sq) e.mv = Math.min(e.mv, .3); }
  }
  function plowStep(e, dt) {
    const S = e.surf || floor, sp = S.floor ? 62 : 46; e.off += e.face * sp * dt; e.ph += sp * dt / 4; e.x = S.l + e.off; e.ft += dt; if (e.ft > .12) { e.ft = 0; e.fr ^= 1; }
    e.y = S.floor ? H : S.t; const fx = e.x + e.face * 20;
    if (S.acc) { const a = S.acc; for (let k = -2; k <= 2; k++) { const i = clamp((((fx + e.face * k * CELL) - S.l) / CELL) | 0, 0, a.n - 1); while (a.h[i] > 0 && e.load < 70) { a.h[i]--; e.load++; } } }
    for (const o of ents) if (o.type === 'snowman' && !o.dead && o.surf === S && Math.abs(o.x - fx) < 12) breakSnowman(o);
    const end = e.face > 0 ? (S.floor ? W + 50 : S.r) : (S.floor ? -50 : S.l);
    if ((e.face > 0 && e.x > end) || (e.face < 0 && e.x < end)) {
      if (!S.floor && e.load > 0) for (let i = 0; i < Math.min(12, e.load / 3); i++) parts.push({ t: 'chip', x: end, y: S.t - rnd(2, 10), vx: e.face * rnd(10, 60), vy: rnd(-90, -20), s: 2, fade: 2 });
      e.load = 0; e.dead = true; }
    if (!S.floor) e.surf = S;
  }

  // ---------- рисование (векторное: гладкие кривые, градиенты, без пикселей) ----------
  const TAU = Math.PI * 2, hash = k => ((Math.imul(k | 0, 2654435761) >>> 0) / 4294967296);
  function accRun(s, i0, j1, p) {
    const h = s.acc.h, c = s.acc.c, pts = [], hv = k => (k < i0 || k >= j1) ? 0 : h[k];
    for (let k = i0 - 1; k <= j1; k += 2) pts.push([s.l + (k + .5) * CELL, s.t - (hv(k - 1) + hv(k) * 2 + hv(k + 1)) / 4 * CELL]);
    if (pts.length < 2) return;
    const top = new Path2D(); top.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) top.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    const L = pts[pts.length - 1]; top.lineTo(L[0], L[1]);
    const fill = new Path2D(top); fill.lineTo(L[0], s.t + 1); fill.lineTo(pts[0][0], s.t + 1); fill.closePath();
    let mh = 0; for (let k = i0; k < j1; k++) if (h[k] > mh) mh = h[k];
    const y0 = s.t - mh * CELL;
    if (theme === 'cold') { const g = cx.createLinearGradient(0, y0, 0, s.t); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d6e4f4'); cx.fillStyle = g; cx.fill(fill); cx.strokeStyle = 'rgba(255,255,255,.95)'; cx.lineWidth = 1.4; cx.lineJoin = cx.lineCap = 'round'; cx.stroke(top); }
    else if (theme === 'spring') { cx.fillStyle = 'rgba(96,172,246,.62)'; cx.fill(fill); cx.strokeStyle = 'rgba(205,238,255,.95)'; cx.lineWidth = 1.2; cx.lineJoin = cx.lineCap = 'round'; cx.stroke(top); }
    else if (theme === 'warm') { const g = cx.createLinearGradient(0, y0, 0, s.t); g.addColorStop(0, '#efd089'); g.addColorStop(1, '#cfa14a'); cx.fillStyle = g; cx.fill(fill); cx.strokeStyle = 'rgba(250,228,160,.9)'; cx.lineWidth = 1.1; cx.stroke(top); }
    else if (theme === 'autumn') {
      cx.fillStyle = '#7b4120'; cx.globalAlpha *= .92; cx.fill(fill); cx.globalAlpha /= .92;
      for (let k = i0; k < j1; k += 3) { const hh = h[k] * CELL; if (hh <= 0) continue; const r1 = hash(k * 7 + (s.l | 0)), r2 = hash(k * 13 + 5), sz = 13 + r1 * 8;
        const q = { x: s.l + k * CELL + (r2 - .5) * 6, y: s.t - hh * (.35 + r1 * .55), rot: r2 * TAU, ph: 0, kind: (r1 * 4) | 0, ci: c[k], size: 26, sc: sz / 26 }; leafFlat(q); }
    }
  }
  const leafFlat = q => { const sp = SAArt.leafSprite(SAArt.KINDS[q.kind % 4], q.ci, 26), w = sp.w * q.sc * .9, h = sp.h * q.sc * .45; cx.save(); cx.translate(q.x, q.y); cx.rotate(q.rot); cx.drawImage(sp.c, -w / 2, -h / 2, w, h * 1.7); cx.restore(); };
  function drawAcc() {
    for (const s of list) { const a = s.acc; if (!a || (s.t < 40 && !s.floor)) continue; const n = a.n, h = a.h; let i = 0;
      while (i < n) { if (!h[i]) { i++; continue; } let j = i; for (;;) { while (j < n && h[j]) j++; let g = j; while (g < n && g - j < 7 && !h[g]) g++; if (g < n && h[g] && g - j < 7) j = g; else break; } accRun(s, i, j); i = j; } }   // близкие участки сливаются в сплошной покров
  }
  // Солнце (тема «Тепло»): рисуется поверх интерфейса в свободной полосе у верхнего края — раньше пряталось за карточкой и терялось на светлом фоне.
  // Яркий диск с тёмно-оранжевым ободком, лучи и мягкое свечение; pointer-events:none, кнопок не касается.
  // Класс позы: смена класса (сидит ↔ идёт ↔ спит) проходит плавным наплывом .16 с вместо мгновенной подмены
  const poseOf = e => e.type === 'cat' ? (e.st === 'sleep' ? 0 : (e.st === 'sit' || e.st === 'look' || e.st === 'idle') ? 1 : 2) : e.type === 'squirrel' ? ((e.st === 'eat' || e.st === 'idle' || e.st === 'sit' || e.st === 'look') ? 1 : 2) : 0;
  // Появление животного: ~0.8 с цифровой «материализации» (блоки собираются, полосы сдвигаются, мерцание). Только при появлении — дальше рисуется как обычно.
  const GLN = .8; let gT = null, gX = null;
  function drawGlitched(e) {
    if (!gT) { gT = document.createElement('canvas'); gT.width = 220; gT.height = 190; gX = gT.getContext('2d'); }
    const real = cx, p = e.gl / GLN, fr = (tick * 14) | 0, hash = n => { const x = Math.sin(n * 127.1 + e.seed * 311.7) * 43758.5453; return x - Math.floor(x); };
    gX.setTransform(1, 0, 0, 1, 0, 0); gX.clearRect(0, 0, 220, 190); gX.setTransform(1, 0, 0, 1, 110 - e.x, 140 - e.y); cx = gX; try { drawEnt0(e); } finally { cx = real; }
    const B = 6, ox = e.x - 110, oy = e.y - 140; real.save(); real.globalAlpha = 1;
    for (let by = 0; by < 190; by += B) {
      const dx = Math.round((hash(by + fr * 3) - .5) * (1 - p) * 22), band = hash(by * .37 + fr) < (1 - p) * .35;       // сдвиг полос
      for (let bx = 0; bx < 220; bx += B) {
        if (hash(bx * 1.7 + by * 3.1) > p * 1.25) continue;                                                      // блоки появляются постепенно
        if (hash(bx + by + fr * 5) < (1 - p) * .22) continue;                                                    // мерцание
        real.drawImage(gT, bx, by, B, B, ox + bx + dx, oy + by, B, B);
        if (band) { real.globalAlpha = .35; real.drawImage(gT, bx, by, B, B, ox + bx + dx + 3, oy + by, B, B); real.globalAlpha = 1; }
      }
    }
    real.fillStyle = 'rgba(190,130,255,.8)'; const n = Math.round((1 - p) * 9);
    for (let i = 0; i < n; i++) { const s = 2 + hash(i + fr) * 4; real.globalAlpha = (1 - p) * .9; real.fillRect(e.x + (hash(i * 9 + fr) - .5) * 70, e.y - 4 - hash(i * 5 + fr * 2) * 56, s, s); }
    real.restore();
  }
  function drawEnt(e) { if (e.gl !== undefined && e.gl < GLN && typeof VoxFX !== 'undefined' && VoxFX.on('fxGlitch') && !e.held) return drawGlitched(e); drawEnt0(e); }
  function drawEnt0(e) {
    const al = A * clamp(e.a, 0, 1); if (al < .01) return; cx.globalAlpha = al; const wnd = SAWind.speed(SAWind.now());
    if (e.type === 'cat' || e.type === 'squirrel') { const pc = poseOf(e); if (e.pc === undefined) { e.pc = pc; e.lst = e.st; } if (pc !== e.pc) { e.xfPrev = e.lst; e.xfT = tick; e.pc = pc; } e.lst = e.st;
      const k = e.xfPrev ? clamp((tick - e.xfT) / .16, 0, 1) : 1;
      if (k < 1 && e.st !== 'climb') { SAArt.draw(cx, { ...e, st: e.xfPrev }, wnd); cx.globalAlpha = al * k; } else e.xfPrev = null; }
    if (e.st === 'climb') { cx.save(); cx.translate(e.x, e.y); cx.rotate(e.face > 0 ? -Math.PI / 2 : Math.PI / 2); SAArt.draw(cx, { ...e, x: 0, y: 0, st: 'walk', spd: 34 }, wnd); cx.restore(); }
    else {
      if (e.held && e.tilt) { cx.save(); cx.translate(e.x, e.y - 14); cx.rotate(e.tilt); cx.translate(-e.x, -(e.y - 14)); SAArt.draw(cx, e, wnd); cx.restore(); } else SAArt.draw(cx, e, wnd);
      if (e.type === 'plow' && e.load > 0) { cx.fillStyle = '#f4f9ff'; const n = Math.min(14, Math.ceil(e.load / 5)); for (let i = 0; i < n; i++) { cx.beginPath(); cx.arc(e.x + e.face * (27 + (i % 4) * 2.6), e.y - 2 - ((i / 4) | 0) * 3.4, 3, 0, TAU); cx.fill(); } }
      if (e.type === 'cat' && e.st === 'sleep') SAArt.drawZ(cx, e.x + e.face * 12, e.y - 20, tick, e.seed, al);
    }
    cx.globalAlpha = A;
  }
  function drawParts() {
    const wnd = SAWind.speed(SAWind.now()); cx.lineCap = 'round';
    for (const q of parts) {
      const al = q.al < 1 ? A * q.al : A; cx.globalAlpha = al;
      if (q.t === 'flake') { cx.globalAlpha = al * (.5 + .11 * q.k); SAArt.drawFlake(cx, q.k, q.x, q.y); }
      else if (q.t === 'drop') {   // капля — штрих со следом вдоль траектории (наклон даёт общий ветер)
        const vx = wnd * q.z * .9, k = .028, a = al * (.3 + .5 * q.z), w = .8 + q.z * .9; cx.strokeStyle = '#a9d5ff'; cx.lineWidth = w;
        cx.globalAlpha = a * .35; cx.beginPath(); cx.moveTo(q.x - vx * k, q.y - q.vy * k); cx.lineTo(q.x, q.y); cx.stroke();
        cx.globalAlpha = a; cx.beginPath(); cx.moveTo(q.x - vx * k * .45, q.y - q.vy * k * .45); cx.lineTo(q.x, q.y); cx.stroke(); }
      else if (q.t === 'ring') { const k = 1 - q.life / q.tot; cx.globalAlpha = al * (1 - k) * .7; cx.strokeStyle = '#cbe8ff'; cx.lineWidth = .9; cx.beginPath(); cx.ellipse(q.x, q.y, (1.5 + k * 6) * (q.big || 1), (.6 + k * 2.2) * (q.big || 1), 0, 0, TAU); cx.stroke(); }
      else if (q.t === 'heart') drawHeart(q.x, q.y, al * clamp(q.life / .4, 0, 1));
      else if (q.t === 'splash') { cx.fillStyle = '#bee2ff'; cx.globalAlpha = al * clamp(q.life / .26, 0, 1) * .85; cx.beginPath(); cx.arc(q.x, q.y, .9, 0, TAU); cx.fill(); }
      else if (q.t === 'rill') { cx.strokeStyle = 'rgba(120,190,255,.85)'; cx.lineWidth = 1.2; cx.beginPath(); cx.moveTo(q.x, q.y); cx.lineTo(q.x, q.y + 3 + Math.min(3, (q.vy / 40) | 0)); cx.stroke(); }
      else if (q.t === 'drip') { cx.fillStyle = 'rgba(120,190,255,.9)'; cx.beginPath(); cx.ellipse(q.x, q.y + 1.4, 1.2, 2, 0, 0, TAU); cx.fill(); }
      else if (q.t === 'grain') { cx.fillStyle = '#e8c97e'; cx.beginPath(); cx.arc(q.x, q.y, 1.1, 0, TAU); cx.fill(); }
      else if (q.t === 'chip') { cx.globalAlpha = A * (q.fade != null ? clamp(q.fade, 0, 1) : 1); cx.fillStyle = '#f4f9ff'; cx.beginPath(); cx.arc(q.x, q.y, 1.4, 0, TAU); cx.fill(); }
      else if (q.t === 'crumb') { cx.globalAlpha = A * clamp(q.fade / .7, 0, 1); cx.fillStyle = '#c99a62'; cx.beginPath(); cx.arc(q.x, q.y, .9, 0, TAU); cx.fill(); }
      else SAArt.drawLeaf(cx, q, tick);
    }
    cx.globalAlpha = A;
  }
  // ---------- события погоды: метель (холод) и гроза (дождь). Плавно усиливают общий ветер и осадки; молния — редкая, одиночная и слабая ----------
  const ev = { on: false, t: 30, flash: null, nextFlash: 0, streaks: [] };
  let evOn = true;
  function bolt(x0) { const pts = [[x0, 0]]; let x = x0, y = 0; while (y < H * .42) { y += rnd(16, 30); x += rnd(-12, 12); pts.push([x, y]); } return pts; }
  function events(dt) {
    const ok = evOn && !leaving && (theme === 'cold' || theme === 'spring');
    if (!ok) { if (ev.on) { ev.on = false; SAWind.setBoost(0); } ev.flash = null; return; }
    ev.t -= dt;
    if (ev.t <= 0) { if (!ev.on) { ev.on = true; ev.t = rnd(14, 24); SAWind.setBoost(theme === 'cold' ? 1 : .7); ev.nextFlash = rnd(2.5, 5); } else { ev.on = false; ev.t = rnd(80, 170); SAWind.setBoost(0); } }
    if (ev.on && theme === 'spring') { ev.nextFlash -= dt; if (ev.nextFlash <= 0 && !ev.flash) { ev.flash = { t: 0, pts: bolt(rnd(.15, .85) * W) }; ev.nextFlash = rnd(6, 12); } }
    if (ev.flash) { ev.flash.t += dt; if (ev.flash.t > .95) ev.flash = null; }
  }
  function drawEvents(dt) {
    const b = SAWind.boost; if (b < .02 && !ev.flash) return;
    if (theme === 'cold' && b > .02) {                                                             // метель: белёсая дымка и быстрые штрихи по ветру
      const g = cx.createLinearGradient(0, 0, W, H); g.addColorStop(0, `rgba(235,244,255,${.04 * b})`); g.addColorStop(.5, `rgba(235,244,255,${.14 * b})`); g.addColorStop(1, `rgba(235,244,255,${.06 * b})`); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
      const wnd = SAWind.speed(SAWind.now()); while (ev.streaks.length < (weak ? 10 : 22)) ev.streaks.push({ x: rnd(0, W), y: rnd(0, H), l: rnd(36, 90), v: rnd(.8, 1.4) });
      cx.strokeStyle = '#fff'; cx.lineWidth = 1; cx.lineCap = 'round';
      for (const st of ev.streaks) { st.x += wnd * 2.4 * st.v * dt; st.y += 14 * dt; if (st.x > W + 200) { st.x = -st.l; st.y = rnd(0, H); } else if (st.x < -st.l - 200) { st.x = W + st.l; st.y = rnd(0, H); } cx.globalAlpha = A * .14 * b; cx.beginPath(); cx.moveTo(st.x, st.y); cx.lineTo(st.x - Math.sign(wnd || 1) * st.l, st.y - 4); cx.stroke(); }
    } else if (theme === 'spring' && b > .02) { cx.fillStyle = `rgba(12,22,44,${.12 * b})`; cx.globalAlpha = A; cx.fillRect(0, 0, W, H); }   // грозовой полумрак
    if (ev.flash) {                                                                                 // молния: плавное нарастание и затухание, никаких мельканий
      const f = ev.flash, k0 = f.t < .07 ? f.t / .07 : Math.max(0, 1 - (f.t - .07) / .8), k = k0 * k0;
      cx.globalAlpha = A; cx.fillStyle = `rgba(214,228,255,${.09 * k})`; cx.fillRect(0, 0, W, H);
      if (f.t < .4) { const kb = Math.max(0, 1 - f.t / .4); cx.lineJoin = cx.lineCap = 'round'; cx.strokeStyle = `rgba(190,215,255,${.22 * kb})`; cx.lineWidth = 5; cx.beginPath(); f.pts.forEach((p, i) => i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])); cx.stroke(); cx.strokeStyle = `rgba(245,250,255,${.6 * kb})`; cx.lineWidth = 1.4; cx.stroke(); }
    }
    cx.globalAlpha = A;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const el = now - last; if (weak && el < 22) return; const dt = Math.min(.05, el / 1000); last = now; tick += dt; SAWind.tick(SAWind.now(), dt); SAField.tick(performance.now());
    if (A !== tA) { A = tA > A ? Math.min(tA, A + dt * aStep) : Math.max(tA, A - dt * aStep); if (A <= 0 && tA === 0) return finish(); }
    if (++nf > 150) { nf = 0; if (slow > 90) { maxEnt = Math.max(2, Math.floor(maxEnt * .7)); } slow = 0; } else if (el > (weak ? 55 : 30)) slow++;
    if (dirty || now > nextRefresh) { refresh(); nextRefresh = now + 400; }
    tick2(dt); events(dt); mouseSurf(dt);
    cx.clearRect(0, 0, W, H); cx.globalAlpha = A; drawAcc(); for (const e of ents) drawEnt(e); drawParts(); drawEvents(dt); cx.globalAlpha = 1;
  }
  let rx = 0, fl = 1, plowTop = false;
  function tick2(dt) {
    if (!leaving) { spawnT -= dt; if (spawnT <= 0) { spawnT = rnd(.4, 1.8); if (moving() < limit()) spawnCreature(); }
      staticT -= dt; if (staticT <= 0) { staticT = rnd(2, 5); spawnStatic(); } plowT -= dt; if (plowT <= 0) { plowT = rnd(6, 12); spawnPlow(); } }
    fl -= dt; if (fl <= 0) { fl = 1; let tot = 0, low = 0; for (const e of ents) if (!e.stat && e.type !== 'plow' && e.st !== 'gone') { tot++; if (e.surf === floor) low++; }
      if (tot >= 3 && low * 2 > tot) { for (const e of ents) if (e.surf === floor && !e.stat && e.type !== 'plow') { e.st = 'gone'; e.life = 0; } spawnT = 0; } }   // большинство внизу → растворяются и появляются выше
    rx -= dt; if (rx <= 0) { rx = .12; relax(); }
    updParts(dt); for (let i = ents.length - 1; i >= 0; i--) { const e = ents[i]; updEnt(e, dt); if (e.dead) { ents[i] = ents[ents.length - 1]; ents.pop(); } }
  }
  function finish() { SAWind.reset(); ev.on = false; ev.flash = null; ev.t = rnd(25, 50); live = false; cancelAnimationFrame(raf); raf = 0; run = false; ents = []; parts = []; surfs.clear(); list = []; cx.clearRect(0, 0, W, H); cv.width = cv.height = 1; W = H = 0; theme = ''; A = tA = 0; leaving = false; const d = doneCb; doneCb = null; if (d) d(); }
  function size() { const d = Math.min(weak ? 1.5 : 2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = Math.round(W * d); cv.height = Math.round(H * d); cx.setTransform(d, 0, 0, d, 0, 0); cx.imageSmoothingEnabled = true; dirty = true; }
  function init() {
    cv = document.createElement('canvas'); cv.id = 'wx-pane'; (document.getElementById('app') || document.body).append(cv); cx = cv.getContext('2d');
    floor = { el: null, floor: true, l: 0, r: 0, t: 0, b: 0, w: 1, acc: new Acc(1), dead: false }; size();
    addEventListener('resize', () => { if (run) size(); });
    document.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = performance.now(); mouse.on = true; }, { passive: true });
    document.documentElement.addEventListener('mouseleave', () => { mouse.on = false; });
    // Звери «живые»: за них можно взять мышью, носить и бросить (бросок учитывает скорость руки). Холст по-прежнему не принимает события —
    // попадание считаем сами и только если под курсором нет кнопки/ссылки/поля ввода, поэтому интерфейс не блокируется.
    const UI = 'button,a,input,select,textarea,label,summary,[role=button],[role=tab],[contenteditable],[draggable=true]';
    const grabAt = (x, y, el) => { if (!run || leaving || (el && el.closest && el.closest(UI))) return null; let best = null, bd = 1e9; for (const e of ents) { if (e.stat || e.type === 'plow' || e.st === 'gone' || e.st === 'climb' || e.a < .5) continue; const w = e.type === 'cat' ? 30 : e.type === 'frog' ? 18 : 22, h = e.type === 'frog' ? 20 : 34, dx = x - e.x, dy = y - (e.y - h * .5); if (Math.abs(dx) < w && Math.abs(dy) < h * .65 + 6) { const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = e; } } } return best; };
    let held = null, curs = '';
    const setCur = c => { if (c !== curs) { curs = c; document.documentElement.style.cursor = c; } };
    const drop = () => { if (!held) return; const e = held; held = null; e.held = false; e.surf = null; e.st = 'air'; e.jmp = false; e.pend = null; e.vx = clamp(e.hvx, -650, 650); e.vy = clamp(e.hvy, -650, 450); e.cr = 0; e.tilt = 0; e.fr = 1; e.react = rnd(.5, 1.2); e.flee = Math.abs(e.vx) > 250 ? 1.2 : 0; setCur(''); };
    document.addEventListener('mousedown', ev => { if (ev.button !== 0) return; const e = grabAt(ev.clientX, ev.clientY, ev.target); if (!e) return; held = e; e.held = true; e.surf = null; e.st = 'air'; e.hvx = e.hvy = 0; e.tilt = 0; e.pend = null; e.cr = 0; e.jmp = false; e.cl = null; mouse.x = ev.clientX; mouse.y = ev.clientY; mouse.on = true; mouse.t = performance.now(); setCur('grabbing'); ev.preventDefault(); }, true);
    document.addEventListener('mousedown', ev => { if (ev.button === 0) mdown = true; }, true); document.addEventListener('mouseup', () => { mdown = false; }, true);
    document.addEventListener('mouseup', drop, true); addEventListener('blur', drop);
    document.addEventListener('mousemove', ev => { if (held) { setCur('grabbing'); return; } if (!run || ev.buttons) return; setCur(grabAt(ev.clientX, ev.clientY, ev.target) ? 'grab' : ''); }, { passive: true });
    const mark = () => { dirty = true; };
    document.addEventListener('scroll', mark, true); document.addEventListener('click', () => setTimeout(mark, 60), true);
    document.addEventListener('visibilitychange', () => { if (!run) return; if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } });
    addEventListener('pagehide', () => finish());
  }
  function start(th, instant, max) {
    if (!cv) init(); if (typeof max === 'number') maxEnt = clamp(max, 0, 24);
    if (run && theme === th && !leaving) { tA = 1; return; }
    finishNow(); theme = th; run = true; leaving = false; size(); ents = []; parts = []; floor.acc = new Acc(Math.ceil(W / CELL)); floor.l = 0; floor.r = W; floor.t = H;
    nextRefresh = 0; surfs.clear(); refresh(); live = true; if (P().max) { const f = instant ? 1 : .6; seed(floor, f); for (const s of surfs.values()) if (s.acc) seed(s, f); }
    ev.on = false; ev.flash = null; ev.t = rnd(25, 50); SAWind.setBoost(0); spawnT = instant ? 0 : 1.2; staticT = instant ? 0 : 4; plowT = rnd(10, 22); A = instant ? 1 : 0; tA = 1; aStep = instant ? 9 : 1.6; last = performance.now(); if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    for (let i = 0; i < (instant ? 6 : 0); i++) spawnStatic();
  }
  function finishNow() { SAWind.reset(); ev.on = false; ev.flash = null; live = false; if (raf) cancelAnimationFrame(raf); raf = 0; run = false; ents = []; parts = []; if (cx) cx.clearRect(0, 0, W, H); const d = doneCb; doneCb = null; if (d) d(); }
  // Плавно убрать всё; промис выполняется, когда холст очищен
  function stop(fast) {
    return new Promise(res => { if (!run) return res(); leaving = true; tA = 0; aStep = fast ? 8 : 1.8; const prev = doneCb; doneCb = () => { if (prev) prev(); res(); }; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } else if (document.hidden) finish(); });
  }
  const count = () => ents.filter(e => !e.stat && e.type !== 'plow').length;
  return { _t: { plow(f) { plowT = 1e9; spawnPlow(f); }, snowman() { spawnStatic(); }, event() { evOn = true; ev.on = true; ev.t = 18; SAWind.setBoost(theme === 'cold' ? 1 : .7); ev.nextFlash = .3; }, mouse(x, y) { mouse.x = x; mouse.y = y; mouse.t = performance.now(); mouse.on = true; },
    ents: () => ents.map(e => ({ gl: e.gl, trust: !!e.trust, held: !!e.held, type: e.type, st: e.st, x: Math.round(e.x), y: Math.round(e.y), nut: e.nut, dead: !!e.dead })),
    // Тестовая расстановка: существо на самой широкой верхней поверхности (поверхность возвращается для расчётов)
    add(type, o = {}) { refresh(); const S = list.filter(q => !q.floor && q.el && q.el.isConnected && q.w > 120 && q.t > 60).sort((a, b) => b.w - a.w)[0] || floor, x = S.l + S.w * (o.at == null ? .5 : o.at), e = newEnt(type, S, x); Object.assign(e, o.set || {}); e.a = 1; e.life = 1e9; ents.push(e); return { x: Math.round(e.x), y: Math.round(e.y), l: Math.round(S.l), r: Math.round(S.r) }; },
    clear() { ents = []; spawnT = 1e9; staticT = 1e9; }, fill(n) { refresh(); for (const s of list) if (s.acc) s.acc.h.fill(Math.min(n, P().max - 1)); } }, setEvents(on) { evOn = on !== false; },  start, stop, setMax(n) { maxEnt = clamp(+n || 0, 0, 24); }, count, get max() { return maxEnt; },
    debug: () => ({ event: ev.on, flash: !!ev.flash, boost: +SAWind.boost.toFixed(2), run, theme, ents: ents.length, moving: moving(), parts: parts.length, surfs: list.length, raf: !!raf, max: maxEnt, acc: list.reduce((n, s) => n + (s.acc ? s.acc.h.reduce((a, b) => a + b, 0) : 0), 0), plow: ents.some(e => e.type === 'plow'), floorAcc: floor ? floor.acc.h.reduce((a, b) => a + b, 0) : 0, load: (ents.find(e => e.type === 'plow') || {}).load || 0, snowmen: ents.filter(e => e.type === 'snowman').length, hearts: parts.filter(q => q.t === 'heart').length }) };
})();
