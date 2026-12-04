// Vox Performance Monitor: разбор данных ОС, расчёт загрузки, «недоступно ≠ 0», советы, жизненный цикл.   node scripts/test-perf.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const P = require('../src/main/core/perf');

// ---- разбор ----
// имя процесса может содержать пробелы и скобки — разбирать надо от последней «)»
const stat = (pid, comm, ut, st) => `${pid} (${comm}) S 1 1 1 0 -1 4194304 100 0 0 0 ${ut} ${st} 0 0 20 0 30 0 100 1000000 500 18446744073709551615`;
assert.strictEqual(P.parseProcStat(stat(5, 'java', 120, 30)), 150);
assert.strictEqual(P.parseProcStat(stat(5, 'my (weird) proc', 10, 5)), 15);
assert.strictEqual(P.parseProcStat('garbage'), null);
assert.strictEqual(P.parseStatm('1000 256000 100 1 0 0 0', 4096), 1000);                // 256000 страниц × 4 КБ = 1000 МБ
assert.strictEqual(P.parseStatm('x'), null);
assert.strictEqual(P.parsePsTime('0:12.50'), 12.5); assert.strictEqual(P.parsePsTime('1:02:03.00'), 3723); assert.strictEqual(P.parsePsTime('2-00:00:01.00'), 172801); assert.strictEqual(P.parsePsTime('abc'), null);
assert.deepStrictEqual(P.parsePs(' 524288 1:00.00\n'), { cpuSec: 60, rssMB: 512 }); assert.strictEqual(P.parsePs(''), null);
assert.deepStrictEqual(P.parseWin('{"CPU":12.5,"WorkingSet64":1073741824}'), { cpuSec: 12.5, rssMB: 1024 });
assert.strictEqual(P.parseWin('{"CPU":null,"WorkingSet64":1}'), null); assert.strictEqual(P.parseWin('not json'), null);
assert.deepStrictEqual(P.parseNvidia('37, 2048, 8192, NVIDIA GeForce RTX 3060\n'), { util: 37, memUsedMB: 2048, memTotalMB: 8192, name: 'NVIDIA GeForce RTX 3060' });
assert.strictEqual(P.parseNvidia('[N/A], [N/A], 8192, X'), null); assert.strictEqual(P.parseNvidia(''), null);

// ---- расчёт на подставных данных ----
const mkDeps = o => {
  let t = 1e6, tick = 0, idle = 0, busy = 0, alive = true, withGpu = false;
  const d = { platform: 'linux', clk: 100, ncpu: () => 4, now: () => t, totalmem: () => 16384 * 1048576, freeMem: 0, freeMemMB: () => 6000,
    cpus: () => [{ times: { user: busy, nice: 0, sys: 0, idle, irq: 0 } }],
    readFile: f => !alive ? null : f.endsWith('/stat') ? stat(77, 'java', tick, 0) : '0 262144 0 0 0 0 0',   // 262144 страниц = 1024 МБ
    run: async cmd => (cmd === 'nvidia-smi' && withGpu) ? '50, 1000, 8000, GPU X' : null };
  return { d, adv: (sec, gameTicks, busyD, idleD) => { t += sec * 1000; tick += gameTicks; busy += busyD; idle += idleD; }, kill: () => { alive = false; }, gpu: v => { withGpu = v; } };
};
(async () => {
  const k = mkDeps(), ev = [], m = new P.Monitor({ emit: (c, x) => ev.push(x), deps: k.d, interval: 1e9 });
  const s = m.start('a', 77, 4096); await new Promise(r => setImmediate(r)); await new Promise(r => setTimeout(r, 20));
  let x = s.samples[0];
  assert(x.gameAlive && x.gameRamMB === 1024 && x.allocMB === 4096);
  assert.strictEqual(x.gameCpu, null); assert.strictEqual(x.sysCpu, null);             // первый замер: разницы ещё нет → «недоступно», НЕ 0
  assert([x.gpu, x.fps, x.tps, x.heapMB].every(v => v === null));                       // нечем измерить → null, не 0
  k.adv(1, 200, 300, 100); await m.sample(s); x = s.samples[1];                           // 1 с: игра +2 с CPU на 4 ядрах → 50%; система 300/(300+100) → 75%
  assert.strictEqual(Math.round(x.gameCpu), 50); assert.strictEqual(Math.round(x.sysCpu), 75);
  k.adv(2, 0, 0, 0); await m.sample(s); x = s.samples[2]; assert.strictEqual(x.gameCpu, 0); assert.strictEqual(x.sysCpu, null);   // простой игры — реальный 0; система без изменений тиков — «нет данных»
  k.gpu(true); const k2 = mkDeps(); k2.gpu(true); const m2 = new P.Monitor({ emit() {}, deps: k2.d, interval: 1e9 }), s2 = m2.start('g', 77, 0); await new Promise(r => setTimeout(r, 20));
  assert.deepStrictEqual(s2.samples[0].gpu, { util: 50, memUsedMB: 1000, memTotalMB: 8000, name: 'GPU X' }); m2.stop('g', true);
  // сводка считается только по существующим значениям
  const sm = m.summary('a'); assert.strictEqual(sm.gameCpu.n, 2); assert.strictEqual(Math.round(sm.gameCpu.avg), 25); assert.strictEqual(Math.round(sm.gameCpu.max), 50);
  // процесс исчез → мониторинг сам останавливается и сообщает итог
  k.kill(); k.adv(1, 0, 0, 0); await m.sample(s); assert(!s.alive && ev.some(e => e.ended && e.summary));
  assert.strictEqual(m.snapshot('a').alive, false); assert.strictEqual(m.snapshot('nope'), null);
  // повторный start заменяет сессию; stop безопасен
  m.stop('zzz'); const s3 = m.start('a', 77, 1); assert(s3 !== s && m.sessions.get('a') === s3); m.stop('a', true);
  // ограничение истории
  const k3 = mkDeps(), m3 = new P.Monitor({ emit() {}, deps: k3.d, interval: 1e9, keep: 5 }), s4 = m3.start('c', 77, 0); await new Promise(r => setTimeout(r, 20)); for (let i = 0; i < 12; i++) { k3.adv(1, 10, 10, 10); await m3.sample(s4); } assert.strictEqual(s4.samples.length, 5); m3.stop('c', true);

  // ---- советы: только по реальным данным ----
  const smp = (o, n = 5) => Array.from({ length: n }, () => ({ gameRamMB: null, gameCpu: null, sysRamUsedMB: 1, sysRamTotalMB: 100, ...o }));
  assert.deepStrictEqual(P.advise(smp({ gameRamMB: 3990 }), 4096).map(a => a.code), ['ramNearLimit']);
  assert.deepStrictEqual(P.advise(smp({ gameRamMB: 1000 }), 4096), []);
  assert.deepStrictEqual(P.advise(smp({}), 4096), [], 'нет данных → нет и советов');
  assert.deepStrictEqual(P.advise(smp({ sysRamUsedMB: 95 }), 4096).map(a => a.code), ['sysRamLow']);
  assert.deepStrictEqual(P.advise(smp({ gameCpu: 95 }), 4096).map(a => a.code), ['cpuHigh']);
  assert.deepStrictEqual(P.advise(smp({ gameCpu: 95 }, 2), 4096), [], 'слишком мало замеров для вывода');

  // ---- настоящее измерение собственного процесса (Linux) ----
  if (process.platform === 'linux') {
    const r = await P.procTimes(process.pid, P.defaults); assert(r && r.rssMB > 5 && r.cpuSec >= 0, 'RSS и CPU текущего процесса читаются');
    assert.strictEqual(await P.procTimes(2 ** 30, P.defaults), null, 'несуществующий процесс → null');
    assert.strictEqual(await P.procTimes(-1, P.defaults), null); assert.strictEqual(await P.procTimes('1; rm -rf /', P.defaults), null);   // pid проверяется как целое число
  }

  // ---- в Instances: запуск включает монитор, выход выключает ----
  const mc = require('../src/main/core/mc'), { Instances } = require('../src/main/core/instances');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')), st = { settings: { selected: 'a1', memory: 3072, compatCheck: false }, account: () => ({ id: 'u', name: 'N', p: 'ely' }) };
  const inst = new Instances({ dataDir: tmp, store: st, emit() {} });
  require('../src/main/core/auth').ensureFresh = async (c, s, a) => a; inst.requireLicense = async a => a; inst.preflight = async () => {};
  let exit; mc.launch = async o => { exit = o.onExit; return { pid: process.pid, kill() {} }; };
  const i = inst.create({ name: 'T', mc: '1.21.1', loader: 'vanilla' }); const j = inst.read(i.id); j.versionId = '1.21.1'; inst.write(j);
  fs.mkdirSync(path.join(inst.shared, 'versions', '1.21.1'), { recursive: true }); fs.writeFileSync(path.join(inst.shared, 'versions', '1.21.1', '1.21.1.json'), '{}');
  await inst.play(i.id); const sn = inst.perf.snapshot(i.id); assert(sn && sn.alive && sn.pid === process.pid && sn.allocMB === 3072);
  exit(0); assert.strictEqual(inst.perf.snapshot(i.id).alive, false);
  st.settings.perfMonitor = false; inst.perf.sessions.clear(); await inst.play(i.id); assert.strictEqual(inst.perf.snapshot(i.id), null, 'выключено в настройках → замеров нет'); exit(0);
  console.log('perf: ok');
})().catch(e => { console.error(e); process.exit(1); });
