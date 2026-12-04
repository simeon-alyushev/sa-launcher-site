'use strict';
/* Vox Art: векторные (без пикселей) рисунки погоды — снежинки, листья, звери, снеговик, песочный замок, снегоуборщик, луна, звёзды
 * и SVG-аксессуары логотипа. Всё нарисовано кодом (Canvas 2D / SVG), оригинальные формы — без внешних картинок.
 * Звери рисуются «скелетом» каждый кадр: ноги — двухзвенные (обратная кинематика), хвост — цепочка с волной, поэтому шаг, бег, прыжок,
 * остановка, взгляд и отдых — плавные переходы одной и той же фигуры, а не смена кадров.
 * Координаты существа: (0,0) — точка опоры на поверхности, фигура смотрит вправо; зеркалит draw().
 */
const SAArt = (() => {
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k;
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  const mkc = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  // Предрисованный спрайт: размер в CSS-пикселях, буфер — в физических (чёткий на HiDPI)
  function sprite(w, h, fn) { const d = dpr(), c = mkc(w * d, h * d), x = c.getContext('2d'); x.scale(d, d); fn(x); return { c, w, h }; }
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = v => clamp(Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k), 0, 255); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const ell = (x, cx, cy, rx, ry, rot = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, TAU); };
  const lg = (x, y0, y1, c0, c1) => { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, c0); g.addColorStop(1, c1); return g; };
  const rg = (x, cx, cy, r, c0, c1, fx = 0, fy = 0) => { const g = x.createRadialGradient(cx + fx, cy + fy, 0, cx, cy, r); g.addColorStop(0, c0); g.addColorStop(1, c1); return g; };
  // Гладкая замкнутая кривая через точки (середины рёбер — узлы квадратичных кривых)
  function blob(x, pts) {
    const n = pts.length; x.beginPath(); x.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; x.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); } x.closePath();
  }
  const stroke = (x, pts, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.lineCap = x.lineJoin = 'round'; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); };
  // Двухзвенная нога: бедро h, стопа f, длины l1/l2; колено выгибается в сторону dir (±1)
  function ik(hx, hy, fx, fy, l1, l2, dir) {
    let dx = fx - hx, dy = fy - hy, d = Math.hypot(dx, dy) || 1e-3; const m = l1 + l2 - .01; if (d > m) { fx = hx + dx / d * m; fy = hy + dy / d * m; dx = fx - hx; dy = fy - hy; d = m; }
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), ux = dx / d, uy = dy / d;
    return [hx, hy, hx + ux * a - uy * h * dir, hy + uy * a + ux * h * dir, fx, fy];
  }
  const limb = (x, k, w, col, foot) => { x.strokeStyle = col; x.lineWidth = w; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(k[0], k[1]); x.lineTo(k[2], k[3]); x.lineTo(k[4], k[5]); x.stroke(); if (foot) { x.fillStyle = col; ell(x, k[4] + foot, k[5] - .6, w * .9 + Math.abs(foot) * .5, w * .55); x.fill(); } };

  // ================= СНЕЖИНКИ (круглые, мягкий край) =================
  const FLAKE_D = [2.2, 3.2, 4.4, 6.4];
  const flakes = FLAKE_D.map((d, i) => sprite(d + 4, d + 4, x => { const c = (d + 4) / 2, g = x.createRadialGradient(c, c, 0, c, c, d / 2 + 1.6); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.55, 'rgba(255,255,255,' + (i > 2 ? .55 : .9) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(c, c, d / 2 + 1.6, 0, TAU); x.fill(); }));
  const drawFlake = (cx, k, px, py) => { const f = flakes[k]; cx.drawImage(f.c, px - f.w / 2, py - f.h / 2, f.w, f.h); };

  // ================= ЛИСТЬЯ =================
  // Контуры в единичном квадрате: черешок внизу (0,1), кончик вверху (0,-1); задана правая половина, левая — зеркало
  const HALF = {
    maple: [[0, -1], [.16, -.66], [.46, -.84], [.38, -.4], [.88, -.34], [.58, -.04], [.82, .26], [.34, .22], [.2, .52], [.05, .46], [.03, .9]],
    oak: [[0, -1], [.22, -.92], [.3, -.72], [.5, -.64], [.4, -.44], [.64, -.3], [.46, -.12], [.64, .06], [.42, .22], [.5, .42], [.26, .5], [.2, .74], [.03, .86]],
    birch: [[0, -1], [.18, -.74], [.34, -.44], [.5, -.06], [.44, .32], [.22, .68], [.03, .84]],
    aspen: [[0, -1], [.3, -.82], [.54, -.42], [.58, .02], [.44, .46], [.2, .76], [.03, .88]]
  };
  const KINDS = Object.keys(HALF);
  const LEAF_COL = [['#e0782b', '#f3a35a'], ['#c8451f', '#e9774a'], ['#e9a62c', '#f6cd6a'], ['#a8512a', '#cf8556'], ['#d9602a', '#f0905a']];
  function leafPath(x, kind) {
    const h = HALF[kind], pts = [...h.map(p => [p[0], p[1]]), ...h.slice(1, -1).reverse().map(p => [-p[0], p[1]])];
    blob(x, pts);
  }
  const leaves = {};
  function leafSprite(kind, ci, size = 26) {
    const key = kind + ci + '/' + size; if (leaves[key]) return leaves[key];
    const [b, hi] = LEAF_COL[ci % LEAF_COL.length];
    return leaves[key] = sprite(size, size, x => {
      x.translate(size / 2, size / 2); const r = size * .43; x.scale(r, r);
      leafPath(x, kind); x.fillStyle = lg(x, -1, 1, hi, b); x.fill();
      x.lineWidth = .06; x.strokeStyle = shade(b, -.4); x.stroke();
      x.strokeStyle = shade(b, -.35); x.lineWidth = .07; x.lineCap = 'round';                              // жилки: средняя и боковые
      x.beginPath(); x.moveTo(0, .98); x.lineTo(0, -.8); x.stroke();
      x.lineWidth = .045; x.beginPath();
      for (let i = 0; i < 4; i++) { const y = .5 - i * .38; x.moveTo(0, y); x.lineTo(.42, y - .3); x.moveTo(0, y); x.lineTo(-.42, y - .3); } x.stroke();
    });
  }
  // Падающий лист: вращение + «переворот» (scaleX = cos) даёт объём; r — угол, f — фаза переворота
  function drawLeaf(cx, q, T) {
    const s = leafSprite(KINDS[q.kind % KINDS.length], q.ci, q.size || 26), flip = Math.cos(T * 2.6 + q.ph), w = s.w * (.28 + .72 * Math.abs(flip)) * (q.sc || 1), h = s.h * (q.sc || 1);
    cx.save(); cx.translate(q.x, q.y); cx.rotate(q.rot); cx.drawImage(s.c, -w / 2, -h / 2, w, h); cx.restore();
  }

  // ================= ЗВЁЗДЫ И ЛУНА =================
  const starS = sprite(14, 14, x => { x.fillStyle = rg(x, 7, 7, 7, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)'); x.beginPath(); x.arc(7, 7, 7, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(7, 7, 1.6, 0, TAU); x.fill(); });
  const starB = sprite(26, 26, x => { x.fillStyle = rg(x, 13, 13, 13, 'rgba(210,225,255,.9)', 'rgba(210,225,255,0)'); x.beginPath(); x.arc(13, 13, 13, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(13, 2); x.quadraticCurveTo(13.8, 12.2, 24, 13); x.quadraticCurveTo(13.8, 13.8, 13, 24); x.quadraticCurveTo(12.2, 13.8, 2, 13); x.quadraticCurveTo(12.2, 12.2, 13, 2); x.fill(); });
  const star = (cx, big, px, py, s = 1) => { const m = big ? starB : starS; cx.drawImage(m.c, px - m.w * s / 2, py - m.h * s / 2, m.w * s, m.h * s); };
  let moonS = null;
  function moon(size = 150) {
    if (moonS && moonS.w === size + 80) return moonS;
    return moonS = sprite(size + 80, size + 80, x => {
      const c = (size + 80) / 2, r = size / 2; x.fillStyle = rg(x, c, c, r + 40, 'rgba(190,210,255,.35)', 'rgba(190,210,255,0)'); x.beginPath(); x.arc(c, c, r + 40, 0, TAU); x.fill();
      x.fillStyle = rg(x, c, c, r, '#fdfbf0', '#d9dcc8', -r * .25, -r * .25); x.beginPath(); x.arc(c, c, r, 0, TAU); x.fill();
      x.save(); x.beginPath(); x.arc(c, c, r, 0, TAU); x.clip();
      for (const [dx, dy, rr] of [[-.3, -.2, .2], [.25, .1, .26], [-.1, .38, .15], [.38, -.32, .12], [-.42, .22, .1]]) { x.fillStyle = 'rgba(150,156,140,.28)'; x.beginPath(); x.arc(c + dx * r, c + dy * r, rr * r, 0, TAU); x.fill(); x.fillStyle = 'rgba(255,255,250,.35)'; x.beginPath(); x.arc(c + dx * r - rr * r * .2, c + dy * r - rr * r * .2, rr * r * .8, 0, TAU); x.fill(); }
      x.restore();
    });
  }

  // ================= ЗВЕРИ =================
  // Общие: e = { ph (фаза шага, рад.), T (время), st, vx, vy, look: {x,y} (направление взгляда, -1…1), bl (моргание <0), pal, nut, sq (сжатие), eat (0..1 жевание) }
  const CAT_PAL = [{ b: '#b7bdd0', d: '#858ca6', l: '#e6e9f4', s: '#6f7690' }, { b: '#e0a35c', d: '#b9772f', l: '#f6dcb4', s: '#8f5622' }, { b: '#5c5f70', d: '#3d3f4d', l: '#9a9db0', s: '#2b2c36' }];
  // Цикл шага: u — доля цикла (0…1), duty — доля времени опоры, A — полуход стопы (px), lift — подъём в фазе переноса.
  // В опоре стопа едет назад РОВНО со скоростью тела (линейно от +A до −A) — ноги не скользят; в переносе плавно идёт вперёд по дуге.
  // Скорость фазы, при которой скольжения нет: рад/с = v · duty · π / A  (см. catRate / crabRate).
  function gait(u, duty, A, lift) { u -= Math.floor(u); if (u < duty) return [A * (1 - 2 * u / duty), 0]; const s = (u - duty) / (1 - duty), k = s * s * (3 - 2 * s); return [-A + 2 * A * k, Math.sin(Math.PI * s) * lift]; }
  const catGait = run => run ? { duty: .45, A: 8, lift: 5 } : { duty: .62, A: 5.5, lift: 3.4 };
  const catRate = run => { const g = catGait(run); return g.duty * Math.PI / g.A; };
  const CRAB_G = { duty: .55, A: 3.6, lift: 3 }, crabRate = () => CRAB_G.duty * Math.PI / CRAB_G.A;
  function tail(x, ox, oy, len, wave, T, col, w, up) {
    const pts = []; for (let i = 0; i <= 9; i++) { const s = i / 9; pts.push([ox - s * len * (1 - up * .6) + Math.sin(T * 2.2 + s * 3) * wave * s, oy - up * len * s * s * 1.2 - s * 2 + Math.cos(T * 1.7 + s * 2.4) * wave * .4 * s]); }
    stroke(x, pts, w, col); stroke(x, pts.slice(6), w * .92, shade(col, -.3));
  }
  function catEye(x, ex, ey, e, closed, sc = 1) {
    if (closed) { x.strokeStyle = '#2a2d3a'; x.lineWidth = 1.1; x.lineCap = 'round'; x.beginPath(); x.arc(ex, ey - .6, 1.8 * sc, .15 * Math.PI, .85 * Math.PI); x.stroke(); return; }
    x.fillStyle = '#e8e27a'; ell(x, ex, ey, 2.2 * sc, 2.5 * sc); x.fill();
    const lx = clamp((e.look || {}).x || 0, -1, 1) * .8, ly = clamp((e.look || {}).y || 0, -1, 1) * .8; x.fillStyle = '#1a1c26'; ell(x, ex + lx, ey + ly, .75 * sc, 1.9 * sc); x.fill();
    x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.arc(ex + lx - .5, ey + ly - .9, .45, 0, TAU); x.fill();
  }
  function catHead(x, hx, hy, e, p, rot, closed, sleepy) {
    x.save(); x.translate(hx, hy); x.rotate(rot);
    x.fillStyle = p.d; for (const s of [-1, 1]) { const ox = s * 3.6 - (sleepy ? 0 : 0); x.beginPath(); x.moveTo(ox - 2.4, -4.2); x.lineTo(ox + (sleepy ? s * 1.2 : .4), -10.2 + (sleepy ? 2 : 0)); x.lineTo(ox + 2.6, -4.6); x.closePath(); x.fill(); }
    x.fillStyle = '#f2a3b4'; for (const s of [-1, 1]) { const ox = s * 3.6; x.beginPath(); x.moveTo(ox - 1.1, -4.8); x.lineTo(ox + .1, -8.2 + (sleepy ? 1.6 : 0)); x.lineTo(ox + 1.3, -4.9); x.closePath(); x.fill(); }
    x.fillStyle = lg(x, -7, 7, shade(p.b, .1), p.b); ell(x, 0, 0, 7.2, 6.2); x.fill();
    x.fillStyle = p.l; ell(x, 1.8, 2.4, 3.8, 2.8); x.fill();                                   // мордочка
    x.strokeStyle = p.s; x.lineWidth = .9; x.lineCap = 'round'; for (const dx of [-1.6, 0, 1.6]) { x.beginPath(); x.moveTo(dx, -6); x.lineTo(dx * .8, -3.8); x.stroke(); }  // полоски на лбу
    catEye(x, -1.9, -.6, e, closed); catEye(x, 4.3, -.6, e, closed);
    x.fillStyle = '#ee8fa4'; x.beginPath(); x.moveTo(1.1, 1.3); x.lineTo(2.9, 1.3); x.lineTo(2, 2.4); x.closePath(); x.fill();
    x.strokeStyle = 'rgba(40,40,56,.75)'; x.lineWidth = .7; x.beginPath(); x.moveTo(2, 2.4); x.lineTo(2, 3.3); x.moveTo(2, 3.3); x.quadraticCurveTo(.8, 4.4, -.4, 3.8); x.moveTo(2, 3.3); x.quadraticCurveTo(3.4, 4.4, 4.6, 3.8); x.stroke();
    x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = .55; for (const s of [-1, 1]) for (const dy of [-.4, .9]) { x.beginPath(); x.moveTo(2 + s * 3.2, 2.4 + dy); x.lineTo(2 + s * 8.4, 1.2 + dy * 2.2); x.stroke(); }  // усы
    x.restore();
  }
  function catWalk(x, e, p) {
    const air = e.st === 'air', T = e.T, ph = e.ph, run = e.run ? 1 : 0, G = catGait(run), u0 = ph / TAU;
    const bob = air ? 0 : Math.abs(Math.sin(ph)) * (.6 + run * .9), by = -15.5 - bob;
    // боковая последовательность шагов: задняя дальняя → передняя дальняя → задняя ближняя → передняя ближняя (сдвиг 1/4 цикла)
    const legs = [[-9.5, .5, p.s, 1], [9, .75, p.s, -1], [-9.5, 0, p.d, 1], [9, .25, p.d, -1]];
    for (const [hx, off, col, dir] of legs) {
      let fx, fy; const front = hx > 0;
      if (air) { const up = e.vy < 0; fx = hx + (front ? (up ? 9 : 3) : (up ? -9 : -3)); fy = by + 4 + (up ? 4 : 11); }
      else { const [o, l] = gait(u0 + off, G.duty, G.A, G.lift); fx = hx + o; fy = -.5 - l; }
      limb(x, ik(hx, by + 4, fx, fy, 7.4, 7.4, front ? -1 : 1), 3.5, col, 1.2);
    }
    tail(x, -13, by - 1, 19, 2.2 + run * 1.6, ph * .28, p.d, 3.4, .5 + run * .25);
    x.fillStyle = lg(x, by - 8, by + 8, shade(p.b, .12), p.d); ell(x, 0, by, 14.5, 7.6, air ? -.15 * clamp(e.vy / 200, -1, 1) : Math.sin(ph * 2) * .02 - run * .04); x.fill();
    x.fillStyle = p.l; ell(x, 4, by + 4.4, 8, 3.3); x.fill();
    x.strokeStyle = p.s; x.lineWidth = 1.2; x.lineCap = 'round'; for (const dx of [-7, -2, 3]) { x.beginPath(); x.moveTo(dx, by - 7); x.quadraticCurveTo(dx + 1.2, by - 4, dx, by - 1.2); x.stroke(); }
    // голова: слегка «стабилизируется» против покачивания корпуса и смотрит вперёд (на бегу ниже и вытянута)
    catHead(x, 16.5 + Math.sin(ph) * .5 + run * 1.5, by - 5.8 - bob * .45 + run * 1.2, e, p, clamp((e.look || {}).y || 0, -1, 1) * .18 - .05 + run * .08, e.bl < 0, false);
  }
  function catSit(x, e, p) {
    const T = e.T, br = Math.sin(T * 1.6 + e.seed) * .35, look = e.st === 'look', ly = look ? clamp(-(e.look || {}).y * .5 + .35, -.1, .6) : 0, lx = clamp((e.look || {}).x || 0, -1, 1);
    tail(x, -11, -3, 20, 2.6, T * (e.st === 'sit' ? .7 : 1), p.d, 3.4, .42);
    x.fillStyle = lg(x, -20, 0, p.b, p.d); ell(x, -3.5, -8.4 + br * .15, 10.4, 9); x.fill();                    // бедро
    x.save(); x.translate(3, -16.5); x.rotate(-1.05); x.fillStyle = lg(x, -8, 8, shade(p.b, .1), p.b); ell(x, 0, 0, 12.5, 7.2 + br * .25); x.fill(); x.restore();   // туловище вертикально
    x.fillStyle = p.l; x.save(); x.translate(6.8, -15); x.rotate(-.35); ell(x, 0, 0, 4.2, 7.4); x.fill(); x.restore();
    x.strokeStyle = p.s; x.lineWidth = 1.2; x.lineCap = 'round'; for (const dy of [-12, -8, -4]) { x.beginPath(); x.moveTo(-9.5, dy); x.quadraticCurveTo(-6.5, dy - 1.4, -3, dy + .4); x.stroke(); }
    for (const [dx, col] of [[7.6, p.d], [11.4, p.b]]) { limb(x, [dx - .5, -19, dx, -10, dx + .5, -1.6], 3.3, col, 1.4); }                                    // передние лапы
    ell(x, -2.4, -1.3, 7.6, 2.4); x.fillStyle = p.d; x.fill();                                                      // задняя стопа
    catHead(x, 10.4 + lx * .8, -29.6 + br - ly * 2, e, p, -ly * .8 + lx * .12, e.bl < 0, false);
  }
  function catSleep(x, e, p) {
    const T = e.T, br = Math.sin(T * 1.25 + e.seed) * .055, sy = 1 + br;
    tail(x, -14, -4, 0, 0, T, p.d, 0, 0);                                                                              // (хвост рисуется ниже дугой)
    x.save(); x.scale(1, sy); x.translate(0, (1 - sy) * 0);
    x.fillStyle = lg(x, -17, 0, shade(p.b, .12), p.d); ell(x, 0, -7.2, 16.5, 7.6); x.fill();
    x.strokeStyle = p.s; x.lineWidth = 1.3; x.lineCap = 'round'; for (const dx of [-9, -3, 3]) { x.beginPath(); x.moveTo(dx, -14); x.quadraticCurveTo(dx + 1.5, -11, dx, -8); x.stroke(); }
    x.restore();
    x.strokeStyle = p.d; x.lineWidth = 3.6; x.lineCap = 'round'; x.beginPath(); x.moveTo(-15, -4.5); x.bezierCurveTo(-21, -1.5, -8, 1.6, 8, -1.6); x.stroke();  // хвост, обвивает снизу
    x.strokeStyle = shade(p.d, -.25); x.lineWidth = 3.2; x.beginPath(); x.moveTo(4, -.4); x.quadraticCurveTo(7, -1, 9, -2.2); x.stroke();
    for (const dx of [10.5, 13.5]) { x.fillStyle = dx > 12 ? p.b : p.d; ell(x, dx, -2.2, 4.1, 2.4); x.fill(); }          // лапы под подбородком
    catHead(x, 13.2, -7.3 + br * 3, e, p, .22, true, true);
  }
  function drawCat(x, e) { const p = CAT_PAL[(e.pal || 0) % CAT_PAL.length]; if (e.st === 'sleep') catSleep(x, e, p); else if (e.st === 'walk' || e.st === 'air' || e.st === 'run' || e.st === 'stop') catWalk(x, e, p); else catSit(x, e, p); }

  // ---- Белка ----
  const SQ = { b: '#b9693a', d: '#8d4a28', l: '#f0d2ae', t: '#c97a44', k: '#2a1a12' };
  // Пушистый хвост: толстый, с «лохматым» контуром (волнистые пряди разной длины), шерстинками вдоль, светлым кончиком.
  // o: raise 0…1 — от «лежит дугой за спиной» до «столбом вверх», sway — волна (px), back — относит кончик назад (в прыжке)
  function sqTail(x, e, base, o) {
    const T = e.T, [bx, by] = base, r = clamp(o.raise, 0, 1), sw = o.sway || 0, bk = o.back || 0;
    const A = [[0, 0], [-15, -8], [-17, -27], [-3, -31]], U = [[0, 0], [-18, -6], [-23, -22], [-8, -32]];
    const c = A.map((a, i) => [bx + mix(a[0], U[i][0], r) - (i >= 2 ? bk * (i === 3 ? 1 : .6) : 0) + (i === 2 ? sw * .55 : i === 3 ? sw : 0), by + mix(a[1], U[i][1], r) + (i >= 2 ? bk * .35 : 0) + (i === 3 ? Math.cos(T * 2.3 + (e.seed || 0)) * .8 : 0)]);
    const N = 24, pts = []; for (let i = 0; i <= N; i++) { const s = i / N, u = 1 - s; pts.push([u * u * u * c[0][0] + 3 * u * u * s * c[1][0] + 3 * u * s * s * c[2][0] + s * s * s * c[3][0], u * u * u * c[0][1] + 3 * u * u * s * c[1][1] + 3 * u * s * s * c[2][1] + s * s * s * c[3][1]]); }
    const L = [], R = [], nor = [];
    pts.forEach((p, i) => {
      const q = pts[Math.min(N, i + 1)], o2 = pts[Math.max(0, i - 1)], dx = q[0] - o2[0], dy = q[1] - o2[1], d = Math.hypot(dx, dy) || 1, s = i / N, nx = -dy / d, ny = dx / d;
      const w = (2.2 + 4.5 * Math.sin(Math.PI * Math.min(1, s * 1.08 + .1))) * (s > .9 ? (1 - (s - .9) * 3.2) : 1);                       // объём: утолщается к середине, кончик закруглён
      const fl = i % 2 ? 1.17 : .86, fl2 = 1 + .09 * Math.sin(i * 1.7 + T * 3 * (o.flutter || .3) + i);                                    // «пряди»: чередование длинных и коротких + лёгкое трепетание
      L.push([p[0] + nx * w * fl * fl2, p[1] + ny * w * fl * fl2]); R.push([p[0] - nx * w * (i % 2 ? .88 : 1.15) * fl2, p[1] - ny * w * (i % 2 ? .88 : 1.15) * fl2]); nor.push([nx, ny, w]);
    });
    const ring = [...L, ...R.reverse()]; blob(x, ring);
    x.fillStyle = lg(x, by - 36, by + 2, SQ.t, SQ.d); x.fill(); x.lineWidth = .8; x.strokeStyle = 'rgba(80,36,16,.45)'; x.stroke();
    x.save(); blob(x, ring); x.clip();
    for (const [off, col, lw] of [[-.55, 'rgba(70,30,14,.2)', 1.6], [.05, 'rgba(255,214,160,.28)', 1.3], [.5, 'rgba(255,230,190,.22)', 1]]) {      // шерстинки вдоль хвоста
      x.strokeStyle = col; x.lineWidth = lw; x.lineCap = 'round'; x.beginPath();
      for (let i = 2; i < N - 1; i += 1) { const [nx, ny, w] = nor[i], p = pts[i], q = pts[i + 1], a = [p[0] + nx * w * off, p[1] + ny * w * off], b = [q[0] + nx * nor[i + 1][2] * off, q[1] + ny * nor[i + 1][2] * off]; if (i % 3 === 0) { x.moveTo(a[0], a[1]); x.lineTo(b[0] + (b[0] - a[0]) * 1.2, b[1] + (b[1] - a[1]) * 1.2); } }
      x.stroke();
    }
    stroke(x, pts.slice(N - 6, N), 7.5, 'rgba(255,226,186,.42)');                                                                              // светлый кончик
    x.restore();
  }
  function sqHead(x, hx, hy, e, rot, mouth) {
    x.save(); x.translate(hx, hy); x.rotate(rot);
    x.fillStyle = SQ.d; for (const [ex, ey] of [[-1.4, -4.6], [2.6, -4.2]]) { x.beginPath(); x.moveTo(ex - 1.8, ey + 1); x.lineTo(ex + .2, ey - 4.4); x.lineTo(ex + 2.2, ey + 1); x.closePath(); x.fill(); x.fillStyle = '#2a1a12'; x.beginPath(); x.moveTo(ex + .2, ey - 4.4); x.lineTo(ex + .6, ey - 6.4); x.lineTo(ex + 1, ey - 4); x.fill(); x.fillStyle = SQ.d; }
    x.fillStyle = lg(x, -5, 5, shade(SQ.b, .1), SQ.b); ell(x, 0, 0, 5.4, 4.9); x.fill();
    x.fillStyle = SQ.l; ell(x, 2.6, 1.6, 3.2, 2.5); x.fill();                                                    // морда
    ell(x, 0, 2, 4.4, 2.8); x.globalAlpha = .45; x.fill(); x.globalAlpha = 1;
    x.fillStyle = '#1b1210'; ell(x, 5.4, .6, 1.1, .9); x.fill();                                                  // нос
    if (e.bl < 0) { x.strokeStyle = SQ.k; x.lineWidth = .9; x.beginPath(); x.moveTo(.4, -.8); x.lineTo(2.2, -.8); x.stroke(); }
    else { const lx = clamp((e.look || {}).x || 0, -1, 1) * .5, ly = clamp((e.look || {}).y || 0, -1, 1) * .5; x.fillStyle = '#17110f'; x.beginPath(); x.arc(1.7 + lx, -.9 + ly, 1.25, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(1.3 + lx, -1.3 + ly, .4, 0, TAU); x.fill(); }
    if (mouth) { x.strokeStyle = 'rgba(50,25,15,.8)'; x.lineWidth = .8; x.beginPath(); x.moveTo(3.2, 3); x.lineTo(5, 3 + mouth * 1.4); x.stroke(); }
    x.restore();
  }
  function nut(x, cx, cy, s, rot = 0) {
    if (s <= .02) return; x.save(); x.translate(cx, cy); x.rotate(rot); x.scale(s, s);
    x.fillStyle = rg(x, 0, 1, 4, '#e0b072', '#a8723a', -1, -1); ell(x, 0, 1, 2.9, 3.5); x.fill();
    x.fillStyle = '#6a4326'; x.beginPath(); x.ellipse(0, -1.6, 3.2, 2, 0, Math.PI, 0); x.closePath(); x.fill(); x.fillStyle = '#8c5d37'; x.beginPath(); x.ellipse(0, -1.8, 2.4, 1.2, 0, Math.PI, 0); x.fill();
    x.strokeStyle = '#4a2c16'; x.lineWidth = .5; x.beginPath(); x.moveTo(0, -3.4); x.lineTo(.4, -4.6); x.stroke(); x.restore();
  }
  const L2 = (a, b, k) => a + (b - a) * k;
  function drawSquirrel(x, e) {
    const T = e.T, ph = e.ph, st = e.st;
    if (st === 'eat' || st === 'idle' || st === 'sit' || st === 'look') {                                          // сидит столбиком
      const eat = st === 'eat', ch = eat ? Math.sin(T * 17) : 0, br = Math.sin(T * 2.6 + (e.seed || 0)) * .3, lx = clamp((e.look || {}).x || 0, -1, 1), ly = clamp((e.look || {}).y || 0, -1, 1);
      const flick = Math.max(0, Math.sin(T * .9 + (e.seed || 0) * 3) - .8) * 25;                                    // редкий взмах хвостом
      sqTail(x, e, [-6, -7], { raise: eat ? .95 : .9 + Math.sin(T * .8) * .06, sway: Math.sin(T * 2.1 + (e.seed || 0)) * 1.6 + flick * .4, flutter: .4 });
      x.fillStyle = lg(x, -26, 0, shade(SQ.b, .08), SQ.d); ell(x, -2, -13 + br * .2, 8.4, 11, .15); x.fill();       // туловище
      x.fillStyle = SQ.l; ell(x, 2, -13, 4.6, 8); x.fill();
      x.fillStyle = shade(SQ.d, -.1); ell(x, -4, -4, 5.4, 4.8); x.fill();                                           // бедро
      x.fillStyle = SQ.d; ell(x, 3, -1.2, 7.6, 2.6); x.fill(); ell(x, 8.6, -.8, 2.8, 1.6); x.fill();             // стопа
      const hx = 3.4 + lx * .8, hy = -26.6 + br + (eat ? ch * .5 : 0) - ly;
      if (eat) { const left = clamp(e.nut == null ? 1 : e.nut, 0, 1);
        limb(x, [3, -21, 5.4, -18.4, 9.2 - ch * .3, -22.4], 2.5, SQ.d, .6); nut(x, 11 - ch * .3, -23.4 + ch * .4, left * 1.05, .4);
        limb(x, [2, -20, 6.4, -17.6, 10, -21.6], 2.5, SQ.t, .8); }
      else { limb(x, [3, -21, 6, -17.6, 8.2, -19.8], 2.5, SQ.d, .7); limb(x, [2, -20, 5, -16.6, 7.4, -18.6], 2.5, SQ.t, .7); }
      sqHead(x, hx, hy, e, -ly * .25, eat ? (ch > 0 ? .8 : 0) : 0);
      return;
    }
    // Бег (поскоки), подготовка к прыжку, полёт, приземление. Координаты ног — в системе тела; земля — на глубине −by.
    const run = clamp((e.spd || 38) / 80, .3, 1), air = st === 'air', pre = st === 'crouch', land = st === 'land', cr = clamp(e.cr || 0, 0, 1), g = Math.sin(ph);
    let by = -11, tilt = 0, comp = 0, F, raise = .35, back = 0, sway = 0, bob = 0, head = 0;
    if (pre || land) {                                                                                             // присел: тело ниже и сжато, задние лапы собраны, хвост опущен
      comp = cr; by = -11 + comp * 3.8; tilt = pre ? -.13 * comp : .1 * comp; const gy = -by;
      F = [[6.5, gy], [4.5, gy], [-8 + comp * 2.6, gy], [-5.5 + comp * 2.6, gy]];
      raise = pre ? .22 : .22 + (1 - comp) * .55; sway = pre ? Math.sin(T * 4) * .5 : -2.4 * comp; head = pre ? -.1 * comp : .12 * comp;
    } else if (air) {                                                                                              // полёт: на подъёме лапы вытянуты вперёд/назад, на спуске — подбираются под тело
      const w = clamp(.5 + e.vy / 440, 0, 1);
      tilt = L2(-.28, .22, w); F = [[L2(14, 10, w), L2(1, 9, w)], [L2(12, 8, w), L2(3, 10, w)], [L2(-15, -5, w), L2(6, 8, w)], [L2(-13, -3, w), L2(8, 9, w)]];
      raise = L2(.08, .4, w); back = L2(8, 3, w); sway = -clamp((e.vx || 0) * .02, -3, 3); head = L2(-.15, .15, w);
    } else {                                                                                                       // поскок
      bob = Math.abs(g) * (2.2 + run * 1.5); by = -11 - bob; tilt = g * .07; const rc = g, gy = 10 + bob;
      F = [[6 + rc * 5, gy - Math.max(0, rc) * 2.5], [6 + rc * 5, gy - Math.max(0, -rc) * 2.5], [-7 - rc * 5, gy - Math.max(0, -rc) * 2.5], [-5 - rc * 5, gy - Math.max(0, rc) * 2.5]];
      raise = .32 + .1 * Math.sin(ph - .6); sway = Math.sin(ph - 1.2) * 2.6 * run; head = 0;                       // хвост запаздывает относительно тела
    }
    sqTail(x, e, [-8, by - 1], { raise, sway, back, flutter: air ? 1.2 : .6 });
    x.save(); x.translate(0, by); x.rotate(tilt);
    const comp2 = 1 - comp * .12;
    limb(x, ik(5, 2, F[1][0], F[1][1], 5, 5, -1), 2.4, SQ.d, 1);                                                    // дальние
    limb(x, ik(-6, 2, F[3][0], F[3][1], 6, 5.4, 1), 2.8, SQ.d, 1.4);
    x.fillStyle = lg(x, -7, 7, shade(SQ.b, .12), SQ.b); ell(x, 0, 0, 10.6 + comp * .8, 6.2 * comp2); x.fill();
    x.fillStyle = SQ.l; ell(x, 2, 3.2, 7, 2.6 * comp2); x.fill();
    x.fillStyle = shade(SQ.d, -.05); ell(x, -6, 1.2 + comp * .6, 5.2 + comp * .6, 5); x.fill();                      // бедро
    limb(x, ik(6, 2, F[0][0], F[0][1], 5, 5, -1), 2.6, SQ.b, 1);                                                    // ближние
    limb(x, ik(-5, 3, F[2][0], F[2][1], 6, 5.4, 1), 3, SQ.d, 1.6);
    sqHead(x, 11.6, -3.6 + (air || pre || land ? 0 : g * .5) + comp * .8, e, .15 - tilt + head, 0);
    x.restore();
  }

  // ---- Лягушка ----
  // Лягушка: покой (дыхание, моргание) → присела (cr↑) → прыжок (ноги разгибаются, потом подбираются) → приземление (cr↓, сжатие) → покой
  function drawFrog(x, e) {
    const T = e.T, air = e.st === 'air', cr = clamp(e.cr || 0, 0, 1), br = Math.sin(T * 3.1 + (e.seed || 0));
    const lx = clamp((e.look || {}).x || 0, -1, 1), ly = clamp((e.look || {}).y || 0, -1, 1), w = air ? clamp(.5 + e.vy / 460, 0, 1) : 0;        // w: 0 — подъём, 1 — спуск
    const rot = air ? clamp(Math.atan2(e.vy, Math.max(40, Math.abs(e.vx))), -.6, .75) : -.1 * cr;
    x.save(); x.translate(0, -6); x.rotate(rot); x.translate(0, 6); x.scale(1 + .08 * cr, 1 - .17 * cr);
    const G = '#5fbf78', D = '#3a8d56', L = '#b8e9b5';
    const hip = [-6.5, -6.2];
    if (air) limb(x, ik(hip[0], hip[1], L2(-22, -12, w), L2(-3.2, -2, w), 9, 10, -1), 4, D, 3);                       // нога выпрямляется на взлёте и подбирается к спуску
    else limb(x, [hip[0], hip[1], -12.2 - cr * 1.2, -3.4 - cr * 3.2, -3.4, -1.2], 4, D, 4);                            // сидит: нога «Z»; перед прыжком колено поднимается
    x.fillStyle = lg(x, -17, 0, shade(G, .12), D); blob(x, [[-12, -7], [-9, -13], [-1, -14], [6, -15], [12, -11], [14.5, -6.4], [11, -2.6], [2, -1.4], [-8, -2.2]]); x.fill();
    x.fillStyle = L; ell(x, 7.5, -3.6 + br * .1, 5.8, 1.9 + Math.max(0, br) * .5); x.fill();
    x.fillStyle = 'rgba(30,90,50,.35)'; for (const [dx, dy, r] of [[-6, -9.6, 1.5], [-1, -11, 1.9], [-9, -6.4, 1.1], [3, -9.4, 1.2]]) { x.beginPath(); x.arc(dx, dy, r, 0, TAU); x.fill(); }
    if (air) limb(x, [8, -4.4, L2(12, 10.8, w), L2(-8, -2.4, w), L2(14.6, 11.6, w), L2(-9.6, .4, w)], 2.4, D, 1.4);   // передние лапы: вперёд на взлёте, вниз на спуске
    else limb(x, [8, -4.4, 10.4 + cr * 1.4, -2, 11.4 + cr * 1.6, -.4], 2.4, D, 1.4);
    for (const [ex, ey, r, c] of [[4.4, -14.6, 3.1, D], [9.6, -14.2, 3.6, G]]) { x.fillStyle = c; x.beginPath(); x.arc(ex, ey, r, 0, TAU); x.fill();
      if (e.bl < 0 || cr > .6) { x.strokeStyle = '#1b2b20'; x.lineWidth = 1; x.beginPath(); x.moveTo(ex - 2, ey); x.lineTo(ex + 2, ey); x.stroke(); }
      else { x.fillStyle = '#f0d96a'; x.beginPath(); x.arc(ex + .2, ey, r * .72, 0, TAU); x.fill(); x.fillStyle = '#111'; ell(x, ex + .4 + lx * 1.1, ey + ly * .9, r * .28, r * .55); x.fill(); } }
    x.strokeStyle = '#1f4a30'; x.lineWidth = .9; x.lineCap = 'round'; x.beginPath(); x.moveTo(14.6, -7.6); x.quadraticCurveTo(8, -5.2, 2, -6.8); x.stroke();
    x.fillStyle = '#1f4a30'; x.beginPath(); x.arc(13.4, -10.4, .5, 0, TAU); x.fill();
    x.restore();
  }

  // ---- Краб (вид спереди, ходит боком) ----
  // Краб идёт боком: ноги — шесть пар с боковой «тетраподной» очерёдностью, стопы в опоре едут назад ровно со скоростью тела (без скольжения),
  // клешни по умолчанию раскрыты и лишь слегка покачиваются.
  function pincer(x, s, open, col, dark) {                                                                     // клешня в локальных координатах: вверх — к кончикам пальцев
    const finger = (ang, hook, c) => { x.save(); x.rotate(ang); x.fillStyle = c; x.beginPath(); x.moveTo(-2.6, 0); x.quadraticCurveTo(-3.8, -4.6, hook * 1.5, -8.2); x.quadraticCurveTo(hook * .4 + 1.6, -4, 2.6, 0); x.closePath(); x.fill(); x.strokeStyle = dark; x.lineWidth = .6; x.stroke(); x.restore(); };
    finger(-open / 2, 1, col); finger(open / 2, -1, col);
  }
  function drawCrab(x, e) {
    const T = e.T, ph = e.ph, mv = clamp(e.mv == null ? ((e.st === 'walk' || e.st === 'run') ? 1 : 0) : e.mv, 0, 1), R = '#d8422b', RH = '#f2735a', RD = '#a22c1d', lx = clamp((e.look || {}).x || 0, -1, 1), ly = clamp((e.look || {}).y || 0, -1, 1);
    const u0 = ph / TAU, G = CRAB_G, bob = mv * Math.abs(Math.sin(ph)) * .6, by = -8.5 - bob;
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {                                                         // ноги: чередуются через одну и между сторонами
      const off = (i % 2) * .5 + (s > 0 ? 0 : .25), [o, l] = gait(u0 + off, G.duty, G.A * mv + .001, G.lift * mv), hx = s * (8 + i * .8), fx = s * (15 + i * 3.2) + o, fy = -l;
      limb(x, ik(hx, by + 3 + i * .5, fx, fy, 6.6, 6.2, -s), 2, RD, .8 * s);                                    // колено — вверх и наружу
    }
    for (const s of [-1, 1]) {                                                                                       // клешни: раскрыты (≈40°), небольшое покачивание
      const open = .72 + (mv ? Math.sin(ph * 2 + s * 1.4) * .06 : Math.sin(T * 1.5 + s * 1.3) * .1 + (e.st === 'look' ? .1 : 0)), lift = mv ? Math.sin(ph * 2 + s) * .9 : Math.sin(T * 1.4 + s) * 1.2;
      const sx = s * 9.6, sy = by - .6, k = ik(sx, sy, s * 17.5, by - 9.5 + lift, 6, 6.4, -s); limb(x, k, 2.6, R);
      x.save(); x.translate(k[4], k[5]); x.rotate(s * .22); x.fillStyle = lg(x, -4, 4, RH, R); ell(x, 0, -.4, 4.4, 3.8); x.fill(); x.translate(0, -2); pincer(x, s, open, R, RD); x.restore();
    }
    x.fillStyle = lg(x, by - 8, by + 8, RH, R); ell(x, 0, by, 12.6, 7.6, mv ? Math.sin(ph * 2) * .015 : 0); x.fill();
    x.fillStyle = 'rgba(255,255,255,.22)'; ell(x, -3, by - 3.8, 6, 2.2, -.2); x.fill();
    x.strokeStyle = RD; x.lineWidth = .8; x.beginPath(); x.moveTo(-5, by + 1.6); x.quadraticCurveTo(0, by + 4.6, 5, by + 1.6); x.stroke();
    for (const s of [-1, 1]) { x.strokeStyle = RD; x.lineWidth = 1.2; x.beginPath(); x.moveTo(s * 3.4, by - 6); x.lineTo(s * 4 + lx * .6, by - 10.6); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.arc(s * 4 + lx * .6, by - 11.4, 2.3, 0, TAU); x.fill(); x.fillStyle = '#151515'; x.beginPath(); x.arc(s * 4 + lx * 1.3, by - 11.2 + ly * .6, 1.2, 0, TAU); x.fill(); }
  }

  // ================= СТАТИЧНЫЕ ОБЪЕКТЫ =================
  // Снеговик: три шара с объёмом, морковка, угольки, пуговицы, шарф (колышется ветром), ручки-веточки, ведёрко/шапка
  function drawSnowman(x, e, wind) {
    const T = e.T, v = e.var || 0, sw = clamp(wind / 60, -1, 1);
    const ball = (cx, cy, r) => { x.fillStyle = 'rgba(40,70,110,.16)'; ell(x, cx + 1.4, cy + 1.6, r, r * .96); x.fill(); x.fillStyle = rg(x, cx, cy, r, '#ffffff', '#cfdcee', -r * .35, -r * .4); x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); };
    x.fillStyle = 'rgba(30,50,90,.14)'; ell(x, 0, 0, 15, 2.4); x.fill();
    x.strokeStyle = '#6b4a2a'; x.lineWidth = 1.5; x.lineCap = 'round'; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(s * 8, -18); x.lineTo(s * 18, -23 + s * sw * 1.2); x.lineTo(s * 21.4, -22.4); x.moveTo(s * 18, -23 + s * sw * 1.2); x.lineTo(s * 20.2, -26.4); x.stroke(); }
    ball(0, -7.2, 8.2); ball(0, -19.4, 6.4); ball(0, -29.4, 5);
    const sc = ['#d94a56', '#3d8be0', '#3da86a'][v % 3];                                                                // шарф
    x.fillStyle = sc; x.beginPath(); x.moveTo(-5.4, -25.2); x.quadraticCurveTo(0, -22.6, 5.4, -25.2); x.lineTo(5.6, -27.2); x.quadraticCurveTo(0, -24.8, -5.6, -27.2); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(3.4, -25.2); x.quadraticCurveTo(5 + sw * 4, -22 + Math.sin(T * 3) * .6, 6 + sw * 7, -17.6 + Math.sin(T * 3.4) * .8); x.lineTo(8.6 + sw * 7, -18.4); x.quadraticCurveTo(7.6 + sw * 4, -22.4, 5.8, -25.8); x.closePath(); x.fill();
    x.fillStyle = '#20252f'; for (const dx of [-1.8, 1.8]) { x.beginPath(); x.arc(dx, -30.4, .85, 0, TAU); x.fill(); } for (const dy of [-19.4, -15.8]) { x.beginPath(); x.arc(0, dy, .95, 0, TAU); x.fill(); }
    x.fillStyle = '#20252f'; for (let i = 0; i < 5; i++) { const a = (i / 4 - .5) * 1.6; x.beginPath(); x.arc(Math.sin(a) * 2.8, -27.6 + Math.cos(a) * 1.4, .45, 0, TAU); x.fill(); }
    x.fillStyle = '#f08a2a'; x.beginPath(); x.moveTo(.4, -29); x.lineTo(7.8, -28); x.lineTo(.4, -27.2); x.closePath(); x.fill();   // нос
    if (v % 2 === 0) { x.fillStyle = '#2a2d3a'; ell(x, 0, -33.4, 5.6, 1.1); x.fill(); x.fillRect(-3.4, -39.2, 6.8, 6); x.fillStyle = sc; x.fillRect(-3.4, -35, 6.8, 1.4); }
    else { x.fillStyle = '#8a97aa'; x.beginPath(); x.moveTo(-4.6, -32.6); x.lineTo(-3.6, -38.4); x.lineTo(3.6, -38.4); x.lineTo(4.6, -32.6); x.closePath(); x.fill(); x.fillStyle = '#b6c2d3'; ell(x, 0, -32.6, 5, 1); x.fill(); }
  }
  function drawAcorn(x) { nut(x, 0, -4, 1.15, 0); }
  function drawCastle(x, e) {
    const T = e.T, S = '#ecd08a', D = '#caa456', DD = '#a8803a';
    x.fillStyle = 'rgba(80,50,10,.18)'; ell(x, 0, 0, 17, 2.2); x.fill();
    const tower = (cx, w, h, cone) => { x.fillStyle = lg(x, -h, 0, '#f6e0a2', D); x.fillRect(cx - w / 2, -h, w, h); x.fillStyle = DD; x.fillRect(cx - w / 2, -h, 1.2, h);
      for (let i = 0; i < 3; i++) { x.fillStyle = '#f6e0a2'; x.fillRect(cx - w / 2 + i * (w - 2.2) / 2, -h - 2.6, 2.2, 2.8); }
      x.fillStyle = DD; x.beginPath(); x.moveTo(cx, -h * .6); x.arc(cx, -h * .6 + 0, 0, 0, 0); x.fill(); x.fillStyle = '#7a5a26'; x.beginPath(); x.ellipse(cx, -h * .62, 1.5, 2.2, 0, 0, TAU); x.fill(); };
    x.fillStyle = lg(x, -11, 0, '#f6e0a2', D); x.fillRect(-11, -11, 22, 11);
    for (let i = 0; i < 4; i++) { x.fillStyle = '#f6e0a2'; x.fillRect(-11 + i * 7.2, -13.6, 3.6, 3); }
    tower(-12, 7, 19); tower(12, 7, 19); tower(0, 8, 24);
    x.fillStyle = '#7a5a26'; x.beginPath(); x.moveTo(-3, 0); x.lineTo(-3, -5); x.arc(0, -5, 3, Math.PI, 0); x.lineTo(3, 0); x.closePath(); x.fill();
    x.strokeStyle = '#6b4a22'; x.lineWidth = .8; x.beginPath(); x.moveTo(0, -26.6); x.lineTo(0, -33); x.stroke();                                              // флажок
    x.fillStyle = '#e5484d'; x.beginPath(); x.moveTo(0, -33); x.quadraticCurveTo(3.6, -32.2 + Math.sin(T * 5) * .8, 6.6, -31 + Math.sin(T * 5 + 1) * .8); x.quadraticCurveTo(3.6, -30.2, 0, -29.6); x.closePath(); x.fill();
  }
  function drawPlow(x, e) {
    const T = e.T, ph = e.ph || 0;
    x.fillStyle = 'rgba(20,30,50,.2)'; ell(x, 0, 0, 20, 2.4); x.fill();
    x.fillStyle = lg(x, -18, -3, '#ffcf55', '#e99a14'); x.beginPath(); x.moveTo(-18, -4); x.lineTo(-18, -12.6); x.quadraticCurveTo(-18, -14, -16.4, -14); x.lineTo(-9, -14); x.lineTo(-7, -19.4); x.quadraticCurveTo(-6.6, -20.2, -5.6, -20.2); x.lineTo(3, -20.2); x.quadraticCurveTo(4.4, -20.2, 4.8, -19); x.lineTo(6.8, -14); x.lineTo(14.6, -13.2); x.quadraticCurveTo(16.4, -13, 16.4, -11.4); x.lineTo(16.4, -4); x.closePath(); x.fill();
    x.fillStyle = '#a8d8f2'; x.beginPath(); x.moveTo(-5.4, -18.4); x.lineTo(-7.2, -14.6); x.lineTo(-1.2, -14.6); x.lineTo(-1.2, -18.4); x.closePath(); x.fill(); x.beginPath(); x.moveTo(.6, -18.4); x.lineTo(.6, -14.6); x.lineTo(6, -14.6); x.lineTo(4, -18.4); x.closePath(); x.fill();
    x.fillStyle = '#d4880f'; x.fillRect(-18, -7.4, 34.4, 1.6);
    const bl = Math.sin(T * 7) > 0; x.fillStyle = bl ? '#ff8a3a' : '#a85a1e'; ell(x, -2, -21.6, 1.8, 1.4); x.fill(); if (bl) { x.fillStyle = 'rgba(255,150,60,.25)'; x.beginPath(); x.arc(-2, -21.6, 5, 0, TAU); x.fill(); }
    for (const wx of [-9, 8]) { x.save(); x.translate(wx, -4); x.fillStyle = '#1e2430'; x.beginPath(); x.arc(0, 0, 4.4, 0, TAU); x.fill(); x.fillStyle = '#8a95a8'; x.beginPath(); x.arc(0, 0, 1.9, 0, TAU); x.fill(); x.rotate(ph * 2); x.strokeStyle = '#8a95a8'; x.lineWidth = .8; x.beginPath(); x.moveTo(-3.2, 0); x.lineTo(3.2, 0); x.moveTo(0, -3.2); x.lineTo(0, 3.2); x.stroke(); x.restore(); }
    x.fillStyle = lg(x, -14, 0, '#e6edf6', '#9eaabd'); x.beginPath(); x.moveTo(17.4, -15); x.quadraticCurveTo(24.4, -12.4, 24.4, -2); x.lineTo(21.4, -.8); x.quadraticCurveTo(20.4, -9, 17.4, -9.6); x.closePath(); x.fill();   // отвал
    x.strokeStyle = '#6d788c'; x.lineWidth = .8; x.beginPath(); x.moveTo(17.4, -4); x.lineTo(21, -3); x.stroke();
  }
  // Общая отрисовка: поместить существо в (x,y), отзеркалить по направлению
  const SIZE = { cat: 1, squirrel: 1, frog: 1, crab: 1, snowman: 1, castle: 1, acorn: 1, plow: 1 };
  function drawBase(cx, e, wind = 0) {
    cx.save(); cx.translate(e.x, e.y); cx.scale((e.face < 0 ? -1 : 1) * (SIZE[e.type] || 1), SIZE[e.type] || 1);
    switch (e.type) {
      case 'cat': drawCat(cx, e); break; case 'squirrel': drawSquirrel(cx, e); break; case 'frog': drawFrog(cx, e); break; case 'crab': drawCrab(cx, e); break;
      case 'snowman': drawSnowman(cx, e, wind * (e.face < 0 ? -1 : 1)); break; case 'castle': drawCastle(cx, e); break; case 'acorn': drawAcorn(cx); break; case 'plow': drawPlow(cx, e); break;
    }
    cx.restore();
  }

  // ---------- «Реалистичный» стиль ----------
  // Те же скелет, шаги и прыжки, но поверх готового рисунка зверя накладывается живая фактура: шерсть/кожа/панцирь по маске силуэта,
  // объём (свет сверху, тень снизу), тёмная кайма по краю силуэта и мягкая тень на земле. Новых спрайтов и картинок не нужно.
  let realMode = false; const REAL = new Set(['cat', 'squirrel', 'frog', 'crab']);
  const RW = 240, RH = 190, RX = 120, RY = 150;                                                  // рабочее полотно и точка «ног» на нём
  let ra = null, rb = null, pats = null;
  function rnd32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function mkPats() {
    const d = dpr(), make = (draw, seed) => { const c = mkc(128 * d, 128 * d), x = c.getContext('2d'), r = rnd32(seed); x.scale(d, d); draw(x, r); const pt = x.createPattern(c, 'repeat'); try { pt.setTransform(new DOMMatrix([1 / d, 0, 0, 1 / d, 0, 0])); } catch (_) {} return pt; };   // фактура рисуется в физических пикселях: на HiDPI остаётся чёткой
    const wrap = (x, px, py, f) => { for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) f(px + ox, py + oy); };
    return {
      fur: make((x, r) => { x.lineCap = 'round'; for (let i = 0; i < 1100; i++) { const px = r() * 128, py = r() * 128, a = 1.57 + (r() - .5) * 1.3, l = 2.5 + r() * 3.5, dark = r() < .6; x.lineWidth = .6 + r() * .5; x.strokeStyle = dark ? `rgba(40,20,5,${.22 + r() * .3})` : `rgba(255,236,205,${.14 + r() * .22})`; wrap(x, px, py, (qx, qy) => { x.beginPath(); x.moveTo(qx, qy); x.lineTo(qx + Math.cos(a) * l, qy + Math.sin(a) * l); x.stroke(); }); } }, 11),
      skin: make((x, r) => { for (let i = 0; i < 70; i++) { const px = r() * 128, py = r() * 128, rr = 2 + r() * 5; wrap(x, px, py, (qx, qy) => { x.fillStyle = `rgba(10,50,10,${.1 + r() * .14})`; x.beginPath(); x.arc(qx, qy, rr, 0, TAU); x.fill(); }); }
        for (let i = 0; i < 160; i++) { const px = r() * 128, py = r() * 128; wrap(x, px, py, (qx, qy) => { x.fillStyle = r() < .5 ? 'rgba(255,255,230,.3)' : 'rgba(0,30,0,.25)'; x.beginPath(); x.arc(qx, qy, .5 + r() * .9, 0, TAU); x.fill(); }); } }, 23),
      shell: make((x, r) => { for (let i = 0; i < 420; i++) { const px = r() * 128, py = r() * 128, rr = .6 + r() * 1.3, dark = r() < .5; wrap(x, px, py, (qx, qy) => { x.fillStyle = dark ? `rgba(80,10,0,${.18 + r() * .2})` : `rgba(255,205,170,${.2 + r() * .22})`; x.beginPath(); x.arc(qx, qy, rr, 0, TAU); x.fill(); }); } }, 37)
    };
  }
  function realDraw(cx, e, wind) {
    const d = dpr(); if (!ra) { ra = mkc(RW * d, RH * d); rb = mkc(RW * d, RH * d); pats = mkPats(); }
    if (ra.width !== Math.round(RW * d)) { ra.width = rb.width = Math.round(RW * d); ra.height = rb.height = Math.round(RH * d); pats = mkPats(); }
    const a = ra.getContext('2d'), b = rb.getContext('2d'), fur = e.type === 'cat' || e.type === 'squirrel';
    a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-over'; a.globalAlpha = 1; a.clearRect(0, 0, ra.width, ra.height); a.setTransform(d, 0, 0, d, 0, 0);
    drawBase(a, { ...e, x: RX, y: RY }, wind);
    a.globalCompositeOperation = 'source-atop';
    // фактура (смещение по seed: у разных зверей рисунок разный)
    a.save(); a.translate((e.seed || 0) * 17 % 128, (e.seed || 0) * 29 % 128); a.fillStyle = fur ? pats.fur : e.type === 'frog' ? pats.skin : pats.shell; a.globalAlpha = fur ? .78 : .8; a.fillRect(-128, -128, RW + 256, RH + 256); a.restore();
    a.globalAlpha = 1; let g = a.createLinearGradient(0, RY - 62, 0, RY + 2);                    // объём: свет сверху — тень снизу
    g.addColorStop(0, 'rgba(255,246,220,.26)'); g.addColorStop(.5, 'rgba(255,246,220,0)'); g.addColorStop(1, 'rgba(15,6,0,.34)'); a.fillStyle = g; a.fillRect(0, 0, RW, RH);
    if (!fur) { const sp = a.createRadialGradient(RX - 6, RY - 22, 0, RX - 6, RY - 22, 22); sp.addColorStop(0, 'rgba(255,255,255,.34)'); sp.addColorStop(1, 'rgba(255,255,255,0)'); a.fillStyle = sp; a.fillRect(0, 0, RW, RH); }   // влажный блик на коже/панцире
    // тёмная кайма по нижнему-правому краю силуэта (внутренняя тень) — даёт ощущение толщины
    b.setTransform(1, 0, 0, 1, 0, 0); b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, rb.width, rb.height); b.drawImage(ra, 0, 0);
    b.globalCompositeOperation = 'source-in'; b.fillStyle = fur ? 'rgba(40,18,4,.55)' : 'rgba(10,30,10,.5)'; b.fillRect(0, 0, rb.width, rb.height);
    b.globalCompositeOperation = 'destination-out'; b.drawImage(ra, -1.7 * d, -2.2 * d);
    a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-atop'; a.drawImage(rb, 0, 0); a.globalCompositeOperation = 'source-over';
    cx.save(); const al = cx.globalAlpha;                                                         // мягкая тень на земле + сам зверь с лёгкой падающей тенью
    if (e.st !== 'air' && e.st !== 'climb') { cx.globalAlpha = al * .3; cx.fillStyle = '#000'; cx.beginPath(); cx.ellipse(e.x, e.y + 1, e.type === 'cat' ? 22 : 16, 3.2, 0, 0, TAU); cx.fill(); cx.globalAlpha = al; }
    cx.shadowColor = 'rgba(0,0,0,.28)'; cx.shadowBlur = 4; cx.shadowOffsetY = 1.5; cx.drawImage(ra, 0, 0, ra.width, ra.height, e.x - RX, e.y - RY, RW, RH); cx.restore();
  }
  function draw(cx, e, wind = 0) { if (realMode && REAL.has(e.type)) realDraw(cx, e, wind); else drawBase(cx, e, wind); }
  const setReal = on => { realMode = !!on; };
  // «Z-z-z» над спящей кошкой (рисуется без зеркала)
  function drawZ(cx, x0, y0, T, seed = 0, base = 1) {
    cx.save(); cx.fillStyle = '#d7e2ff';
    for (let i = 0; i < 3; i++) { const k = ((T * .5 + i / 3 + seed) % 1), a = Math.sin(k * Math.PI) * .75 * base, s = 6 + k * 8; cx.globalAlpha = a; cx.font = `italic 700 ${s}px system-ui,sans-serif`; cx.fillText('z', x0 + k * 12 + i * 2, y0 - k * 22); }
    cx.restore();
  }
  // Крошки при еде и т. п. рисует pane.js как частицы

  // ================= SVG-аксессуары логотипа (то же соотношение сторон, что у прежних картинок) =================
  const svg = (w, h, body) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 10}" height="${h * 10}">${body}</svg>`);
  const assets = {
    umbrella: svg(26, 32, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f4d"/><stop offset="1" stop-color="#0d0f14"/></linearGradient></defs><path d="M13 .6v3" stroke="#222" stroke-width="1.2" stroke-linecap="round"/><path d="M.8 13.6C1.6 6.6 6.6 3 13 3s11.4 3.6 12.2 10.6c-1.2-1.6-2.4-1.9-3.6-.4-1.2-1.5-2.6-1.5-3.8 0-1.2-1.5-2.6-1.5-3.8 0-1.2-1.5-2.6-1.5-3.8 0-1.2-1.5-2.4-1.5-3.6 0-1.2-1.5-2.4-1.2-3.6.4z" fill="url(#g)"/><path d="M13 3C9.6 5.6 8.4 9.6 8.2 13M13 3c3.4 2.6 4.6 6.6 4.8 10M13 3v10.4M13 3C6.8 4.4 4 8.6 3.4 13M13 3c6.2 1.4 9 5.6 9.6 10" fill="none" stroke="#5a6072" stroke-width=".5" opacity=".7"/><path d="M13 13.4v14.4c0 1.8 1.1 2.8 2.7 2.8 1.6 0 2.5-1 2.5-2.4" fill="none" stroke="#1a1c22" stroke-width="1.3" stroke-linecap="round"/><path d="M6 6.4C8 4.6 10.4 3.8 13 3.8" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width=".8" stroke-linecap="round"/>`),
    hat: svg(19, 9, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e84a55"/><stop offset="1" stop-color="#b5232f"/></linearGradient></defs><circle cx="9.5" cy="1.7" r="1.7" fill="#fff"/><path d="M2 6.6C2.2 3.6 5.4 1.8 9.5 1.8s7.3 1.8 7.5 4.8z" fill="url(#g)"/><path d="M5 6.6C5 4.2 6.4 2.6 7.6 2.2M9.5 6.6V1.9M14 6.6c0-2.4-1.4-4-2.6-4.4" fill="none" stroke="#8a1a24" stroke-opacity=".45" stroke-width=".5"/><rect x=".8" y="5.8" width="17.4" height="3" rx="1.5" fill="#fff"/><path d="M2 6.5h15" stroke="#dde6f2" stroke-width=".5"/>`),
    nightcap: svg(21, 10, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b6fd6"/><stop offset="1" stop-color="#3b3f9a"/></linearGradient></defs><path d="M1.6 8.6C2.6 4 6 1.4 11 1.4c3 0 5.8 1.2 7.4 3.4 1 1.4 1.4 2.4 1.6 3.8z" fill="url(#g)"/><path d="M11 1.8C14.4 1.8 17 3 18.6 5.2" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width=".6"/><path d="M18 3.4c1.4-.4 2-1.4 1.8-2.4" fill="none" stroke="#3b3f9a" stroke-width="1.8" stroke-linecap="round"/><circle cx="19.8" cy="1.4" r="1.4" fill="#fff"/><rect x=".6" y="7.6" width="19.4" height="2.2" rx="1.1" fill="#e9eefc"/><circle cx="6" cy="4.6" r=".5" fill="#ffe27a"/><circle cx="10.6" cy="3.6" r=".4" fill="#ffe27a"/><circle cx="13.6" cy="5.6" r=".45" fill="#ffe27a"/>`),
    shades: svg(16, 5, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3142"/><stop offset="1" stop-color="#0b0e15"/></linearGradient></defs><path d="M.4 1.2h15.2" stroke="#0b0e15" stroke-width="1" stroke-linecap="round"/><path d="M1 1.2h6l-.5 2.2C6.2 4.4 5.4 4.8 4.4 4.8H3.2C2 4.8 1.2 3.8 1 2.6z" fill="url(#g)"/><path d="M15 1.2H9l.5 2.2c.3 1 1.1 1.4 2.1 1.4h1.2c1.2 0 2-1 2.2-2.2z" fill="url(#g)"/><path d="M2 1.8l2 0M10.4 1.8l2 0" stroke="#8fa5d6" stroke-opacity=".7" stroke-width=".6" stroke-linecap="round"/>`),
    leafUrls: [0, 1, 3].map(i => { const [b, hi] = LEAF_COL[i], k = KINDS[i % KINDS.length], h = HALF[k], pts = [...h, ...h.slice(1, -1).reverse().map(p => [-p[0], p[1]])].map(p => [p[0] * 4.2 + 5, p[1] * 4.2 + 5]);
      const d = (() => { const n = pts.length; let s = `M${(pts[n - 1][0] + pts[0][0]) / 2} ${(pts[n - 1][1] + pts[0][1]) / 2}`; for (let j = 0; j < n; j++) { const p = pts[j], q = pts[(j + 1) % n]; s += `Q${p[0]} ${p[1]} ${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2}`; } return s + 'Z'; })();
      return svg(10, 10, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><path d="${d}" fill="url(#g)" stroke="${shade(b, -.4)}" stroke-width=".25"/><path d="M5 9.4V1.6" stroke="${shade(b, -.35)}" stroke-width=".3" stroke-linecap="round"/>`); })
  };

  return { gait, catGait, catRate, crabRate, CRAB_G, TAU, clamp, dpr, sprite, shade, ell, flakes, FLAKE_D, drawFlake, KINDS, LEAF_COL, leafSprite, drawLeaf, star, moon, draw, setReal, get real() { return realMode; }, drawZ, nut, assets, ik };
})();
