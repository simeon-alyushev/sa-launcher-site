// Сон интерфейса: во время игры свёрнутое окно закрывается, возвращается по трею/повторному запуску/концу игры.   node scripts/test-sleep.js
const assert = require('assert'), { Sleeper } = require('../src/main/core/sleep');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mk = (o = {}) => { const log = []; const st = { game: true, hidden: true, enabled: true, ...o };
  const s = new Sleeper({ delay: 30, enabled: () => st.enabled, gameRunning: () => st.game, hidden: () => st.hidden, destroy: () => log.push('destroy'), wake: () => log.push('wake'), tray: on => log.push(on ? 'tray+' : 'tray-') }); return { s, st, log }; };
(async () => {
  { const { s, log } = mk(); s.hiddenNow(); await sleep(60); assert.deepStrictEqual(log, ['tray+', 'destroy'], 'игра идёт, окно свёрнуто — окно закрыто'); assert(s.asleep); }
  { const { s, log } = mk(); s.hiddenNow(); s.visibleNow(); await sleep(60); assert.deepStrictEqual(log, [], 'окно вернули вовремя — не закрываем'); }
  { const { s, log } = mk({ game: false }); s.hiddenNow(); await sleep(60); assert.deepStrictEqual(log, [], 'игры нет — окно не трогаем'); }
  { const { s, log } = mk({ enabled: false }); s.hiddenNow(); await sleep(60); assert.deepStrictEqual(log, [], 'выключено в настройках'); }
  { const { s, st, log } = mk(); s.hiddenNow(); st.hidden = false; await sleep(60); assert.deepStrictEqual(log, [], 'окно успели открыть без события'); }
  { const { s, st, log } = mk(); s.hiddenNow(); await sleep(60); log.length = 0; assert(s.wake() && s.asleep === false); assert.deepStrictEqual(log, ['tray-', 'wake'], 'клик по трею'); assert(!s.wake(), 'второй раз ничего'); }
  { const { s, st, log } = mk(); s.hiddenNow(); await sleep(60); log.length = 0; st.game = true; assert(!s.gameEnded(), 'игра ещё идёт (вторая) — спим'); st.game = false; assert(s.gameEnded()); assert.deepStrictEqual(log, ['tray-', 'wake'], 'игра закрылась — окно вернулось'); }
  { const { s, log } = mk(); s.hiddenNow(); await sleep(60); s.hiddenNow(); await sleep(60); assert.strictEqual(log.filter(x => x === 'destroy').length, 1, 'повторное событие не закрывает дважды'); }
  console.log('OK sleep');
})().catch(e => { console.error('FAIL', e.stack); process.exit(1); });
