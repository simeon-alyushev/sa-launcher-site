'use strict';
// «Сон» интерфейса: пока идёт игра, а окно лаунчера свёрнуто/скрыто, окно целиком закрывается — процессы Chromium
// (рендерер, GPU, ~200–400 МБ) выгружаются, в памяти остаётся только лёгкий главный процесс и значок в трее.
// Окно возвращается по клику на значок, повторному запуску лаунчера или когда игра закрылась.
class Sleeper {
  // env: { enabled(): bool, gameRunning(): bool, hidden(): bool — окно есть и не видно, destroy(): закрыть окно, wake(): создать окно,
  //        tray(on): показать/убрать значок, delay: мс до сна }
  constructor(env) { this.env = env; this.asleep = false; this.t = null; }
  // окно свернули/скрыли
  hiddenNow() {
    clearTimeout(this.t);
    if (this.asleep || !this.env.enabled()) return;
    this.t = setTimeout(() => { this.t = null; if (this.env.gameRunning() && this.env.hidden()) this.sleep(); }, this.env.delay != null ? this.env.delay : 15000);
  }
  // окно вернули (restore/show/focus) — спать не нужно
  visibleNow() { clearTimeout(this.t); this.t = null; }
  sleep() { if (this.asleep) return; this.asleep = true; try { this.env.tray(true); } catch (_) {} this.env.destroy(); }
  wake() { if (!this.asleep) return false; this.asleep = false; clearTimeout(this.t); try { this.env.tray(false); } catch (_) {} this.env.wake(); return true; }
  // игра закрылась: если интерфейс спит и других игр нет — вернуть окно
  gameEnded() { if (this.asleep && !this.env.gameRunning()) return this.wake(); return false; }
}
module.exports = { Sleeper };
