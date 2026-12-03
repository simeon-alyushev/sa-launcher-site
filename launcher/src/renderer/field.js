'use strict';
/* Физика курсора Voxlin: мышь — «рука в воздухе». Движение курсора создаёт поле воздушного потока вокруг указателя; частицы погоды
 * (снег, дождь, листья, песок) получают от него ИМПУЛЬС и сохраняют его, постепенно теряя (сопротивление воздуха), после чего
 * возвращаются к обычному движению под ветром и гравитацией — их собственные скорости при этом не затираются.
 *
 *   • сила зависит от скорости мыши (насыщается: даже резкий рывок не «взрывает» всё окно), расстояния до курсора (плавный спад к краю),
 *     направления движения (поток идёт и вдоль движения мыши, и от курсора в стороны);
 *   • радиус растёт со скоростью (60…180 px); при скорости ниже порога и вне окна поле выключено — расчёт для частиц сводится к двум сравнениям;
 *   • каждый тип частиц задаёт «массу» (gain) и сопротивление (drag): снежинка лёгкая и долго несёт импульс, капля тяжёлая и почти не отклоняется, лист ещё и закручивается.
 * Модуль ничего не блокирует: события мыши только читаются (passive), элементы интерфейса не затрагиваются.
 */
const SAField = (() => {
  const S = { x: -1e4, y: -1e4, vx: 0, vy: 0, sp: 0, t: 0, on: false, act: false, R: 0, ux: 0, uy: 0 };
  const MAX_I = 1300, THRESH = 18;
  function move(x, y, tms) {                                   // событие мыши (tms — миллисекунды)
    if (S.on && tms > S.t) {
      const dt = Math.max(.004, (tms - S.t) / 1000), k = Math.min(1, dt * 16);
      S.vx += ((x - S.x) / dt - S.vx) * k; S.vy += ((y - S.y) / dt - S.vy) * k;            // сглаженная скорость: дрожание руки не даёт всплесков
    } else { S.vx = S.vy = 0; }
    S.x = x; S.y = y; S.t = tms; S.on = true;
  }
  function leave() { S.on = false; S.act = false; S.vx = S.vy = 0; S.sp = 0; }
  // Раз в кадр: если курсор давно не двигался, поток затухает сам
  function tick(tms) {
    if (!S.on) { S.act = false; S.sp = 0; return; }
    const idle = Math.max(0, (tms - S.t) / 1000 - .04), raw = Math.hypot(S.vx, S.vy), f = Math.exp(-idle * 10);
    S.sp = raw * f; S.act = S.sp > THRESH;
    if (S.act) { S.R = 56 + Math.min(84, S.sp * .07); S.ux = S.vx / raw; S.uy = S.vy / raw; }
  }
  // Применить поле к частице p и продвинуть её собственный импульс. Возвращает величину полученного в этом кадре толчка (px/с).
  function push(p, dt, gain = 1, drag = 1.6, spin = 0) {
    let hit = 0;
    if (S.act) {
      const dx = p.x - S.x, dy = p.y - S.y, R = S.R;
      if (dx < R && dx > -R && dy < R && dy > -R) {
        const d2 = dx * dx + dy * dy;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1, f = 1 - d / R, k = f * f * (S.sp / (S.sp + 300)) * gain * 6200 * dt;
          let ix = (p.ix || 0) + (S.ux * .7 + dx / d * .62) * k, iy = (p.iy || 0) + (S.uy * .62 + dy / d * .55) * k;
          const m = Math.hypot(ix, iy); if (m > MAX_I) { ix *= MAX_I / m; iy *= MAX_I / m; }
          p.ix = ix; p.iy = iy; hit = k / dt;
          if (spin) p.rv = Math.max(-9, Math.min(9, (p.rv || 0) + (dx >= 0 ? 1 : -1) * f * S.sp * spin * dt * .02));   // лист закручивает
        }
      }
    }
    if (p.ix || p.iy) {
      p.x += p.ix * dt; p.y += p.iy * dt; const dec = Math.exp(-drag * dt); p.ix *= dec; p.iy *= dec;
      if (Math.abs(p.ix) < .4 && Math.abs(p.iy) < .4) p.ix = p.iy = 0;
    }
    return hit;
  }
  function attach(doc) {
    doc.addEventListener('mousemove', e => move(e.clientX, e.clientY, performance.now()), { passive: true });
    doc.documentElement.addEventListener('mouseleave', leave);
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) leave(); });
  }
  if (typeof document !== 'undefined') attach(document);
  return { S, move, leave, tick, push, attach, THRESH };
})();
