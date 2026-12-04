'use strict';
/* Общий ветер Voxlin: один источник для фона (fx.js), панели (pane.js) и персонажей — снег, дождь, листья и шарф снеговика качаются синхронно.
 * Чистая функция времени (без собственного таймера и DOM): speed(t) — px/с, положительный ветер дует вправо.
 *   • базовый ветер — сумма медленных синусов с несоизмеримыми периодами (не повторяется заметно);
 *   • порывы — редкие плавные всплески;
 *   • boost (0…1) — «буря/метель»: плавно усиливает ветер; задаёт погодный цикл (метель/гроза) из pane.js.
 */
const SAWind = (() => {
  let boost = 0, target = 0, lastT = -1;
  const smooth = (a, b, k) => a + (b - a) * k;
  // t — секунды (любая монотонная шкала). Результат ограничен ±MAX.
  const MAX = 170;
  function base(t) { return Math.sin(t * .31) * 14 + Math.sin(t * .83 + 1.3) * 7 + Math.sin(t * .113 + 4) * 10; }
  function gust(t) { const g = Math.sin(t * .17 + 2) * Math.sin(t * .047 + .5); return g > .55 ? (g - .55) / .45 * 38 * Math.sign(Math.sin(t * .021 + 1)) : 0; }
  function speed(t) { return Math.max(-MAX, Math.min(MAX, base(t) + gust(t) + boost * (95 + 35 * Math.sin(t * .9)))); }
  // Плавное приближение boost к цели; вызывается из кадров (повторные вызовы с тем же t безопасны)
  function tick(t, dt) { if (t === lastT) return; lastT = t; boost = smooth(boost, target, Math.min(1, dt * .8)); }
  const setBoost = v => { target = Math.max(0, Math.min(1, +v || 0)); };
  const reset = () => { boost = target = 0; lastT = -1; };
  const now = () => performance.now() / 1000;   // общая шкала времени для всех слоёв
  return { speed, tick, setBoost, reset, now, MAX, get boost() { return boost; } };
})();
