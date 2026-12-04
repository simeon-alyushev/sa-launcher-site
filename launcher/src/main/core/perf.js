'use strict';
// Vox Performance Monitor: настоящие измерения процесса игры и системы. Всё, что измерить нельзя, возвращается как null («недоступно»),
// а не как 0 — интерфейс показывает «недоступно», а не выдуманную цифру.
//  Измеряется:  загрузка CPU и память (RSS) процесса игры; загрузка CPU и память системы; GPU — только если есть nvidia-smi.
//  НЕ измеряется без отдельного мода: FPS, TPS, куча Java. Мы их не выдумываем: поля остаются null.
// Платформы: Linux (/proc), macOS (ps), Windows (PowerShell Get-Process). Каждый способ можно подменить в тестах (deps).
const fs = require('fs'), os = require('os'), cp = require('child_process');

// ---- разбор (чистые функции) ----
// Linux: /proc/<pid>/stat → общее процессорное время (тики) и /proc/<pid>/statm → RSS (страницы)
function parseProcStat(txt) {
  const i = txt.lastIndexOf(')'); if (i < 0) return null;
  const f = txt.slice(i + 2).split(' ');                                        // f[0] = state, utime = f[11], stime = f[12]
  const u = Number(f[11]), s = Number(f[12]); return Number.isFinite(u) && Number.isFinite(s) ? u + s : null;
}
function parseStatm(txt, pageSize = 4096) { const p = Number(String(txt).trim().split(/\s+/)[1]); return Number.isFinite(p) ? p * pageSize / 1048576 : null; }
// macOS/BSD: ps -o rss=,time= → «  123456 0:12.34» (rss в КБ, время [[дд-]чч:]мм:сс.дд)
function parsePsTime(t) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(String(t).trim()); if (!m) return null;
  return (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+m[3]) * 60 + parseFloat(m[4]);
}
function parsePs(out) { const m = /^\s*(\d+)\s+(\S+)\s*$/m.exec(String(out)); if (!m) return null; const sec = parsePsTime(m[2]); return sec == null ? null : { cpuSec: sec, rssMB: +m[1] / 1024 }; }
// Windows: PowerShell → JSON { CPU: секунды, WorkingSet64: байты }
function parseWin(out) { try { const j = JSON.parse(String(out).trim()); if (typeof j.CPU !== 'number' || typeof j.WorkingSet64 !== 'number') return null; const c = j.CPU, w = j.WorkingSet64; return Number.isFinite(c) && Number.isFinite(w) ? { cpuSec: c, rssMB: w / 1048576 } : null; } catch (_) { return null; } }
// nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,name --format=csv,noheader,nounits
function parseNvidia(out) {
  const l = String(out).trim().split(/\r?\n/)[0]; if (!l) return null; const p = l.split(',').map(s => s.trim());
  const u = Number(p[0]), mu = Number(p[1]), mt = Number(p[2]); if (![u, mu, mt].every(Number.isFinite)) return null;
  return { util: u, memUsedMB: mu, memTotalMB: mt, name: p.slice(3).join(',') };
}

// ---- сбор ----
const run = (cmd, args, timeout = 2500) => new Promise(res => { try { cp.execFile(cmd, args, { timeout, windowsHide: true }, (e, out) => res(e ? null : String(out))); } catch (_) { res(null); } });
const defaults = {
  platform: process.platform, cpus: () => os.cpus(), totalmem: () => os.totalmem(), freemem: () => os.freemem(), now: () => Date.now(), ncpu: () => (os.cpus() || []).length || 1,
  readFile: f => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return null; } }, run, clk: 100,
  freeMemMB: () => os.freemem() / 1048576
};

// Процесс: возвращает { cpuSec, rssMB } (накопленное время CPU и текущая память) или null, если процесса нет / данные недоступны
async function procTimes(pid, d) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (d.platform === 'linux') {
    const st = d.readFile(`/proc/${pid}/stat`), sm = d.readFile(`/proc/${pid}/statm`); if (st == null || sm == null) return null;
    const ticks = parseProcStat(st), rss = parseStatm(sm); if (ticks == null || rss == null) return null; return { cpuSec: ticks / d.clk, rssMB: rss };
  }
  if (d.platform === 'win32') { const o = await d.run('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Get-Process -Id ${pid} | Select-Object CPU,WorkingSet64 | ConvertTo-Json -Compress`]); return o ? parseWin(o) : null; }
  const o = await d.run('ps', ['-o', 'rss=,time=', '-p', String(pid)]); return o ? parsePs(o) : null;     // macOS и прочие
}
async function gpu(d) { if (d.platform === 'darwin') return null; const o = await d.run('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used,memory.total,name', '--format=csv,noheader,nounits'], 2000); return o ? parseNvidia(o) : null; }

function cpuTotals(d) { let idle = 0, total = 0; for (const c of d.cpus() || []) { const t = c.times || {}; idle += t.idle || 0; total += (t.user || 0) + (t.nice || 0) + (t.sys || 0) + (t.idle || 0) + (t.irq || 0); } return { idle, total }; }

class Monitor {
  constructor({ emit, deps = {}, interval = null, keep = 200 } = {}) {
    this.emit = emit || (() => {}); this.d = { ...defaults, ...deps }; this.keep = keep; this.sessions = new Map();
    this.interval = interval || (this.d.platform === 'win32' ? 3000 : 2000);          // на Windows каждый замер — запуск PowerShell, поэтому реже
  }
  // allocMB — сколько памяти выделено игре (для сравнения с реальным потреблением)
  start(id, pid, allocMB) {
    this.stop(id, true);
    const s = { id, pid, allocMB: allocMB || null, samples: [], prevProc: null, prevCpu: null, startedAt: this.d.now(), alive: true, timer: null, busy: false, gpuOk: null };
    this.sessions.set(id, s); const tick = () => this.sample(s).catch(() => {}); s.timer = setInterval(tick, this.interval); if (s.timer.unref) s.timer.unref(); tick(); return s;
  }
  stop(id, silent) { const s = this.sessions.get(id); if (!s) return; clearInterval(s.timer); s.timer = null; s.alive = false; if (!silent) this.emit('perf', { id, ended: true, summary: this.summary(id) }); }
  async sample(s) {
    if (!s.alive || s.busy) return; s.busy = true;
    try {
      const d = this.d, t = d.now(), tot = cpuTotals(d), pr = await procTimes(s.pid, d);
      let sysCpu = null; if (s.prevCpu) { const dt = tot.total - s.prevCpu.total, di = tot.idle - s.prevCpu.idle; if (dt > 0) sysCpu = Math.max(0, Math.min(100, (1 - di / dt) * 100)); } s.prevCpu = tot;
      let gameCpu = null;
      if (pr && s.prevProc && t > s.prevProc.t) { const used = pr.cpuSec - s.prevProc.cpuSec, wall = (t - s.prevProc.t) / 1000; if (used >= 0) gameCpu = Math.max(0, used / wall / d.ncpu() * 100); }   // % от всех ядер (как в диспетчере задач)
      if (pr) s.prevProc = { t, cpuSec: pr.cpuSec };
      const total = d.totalmem() / 1048576, free = d.freeMemMB();
      let g = null; if (s.gpuOk !== false) { g = await gpu(d); if (s.gpuOk == null) s.gpuOk = !!g; }          // нет nvidia-smi — больше не пробуем
      const x = { t, gameAlive: !!pr, gameCpu, gameRamMB: pr ? pr.rssMB : null, allocMB: s.allocMB, sysCpu, sysRamUsedMB: total - free, sysRamTotalMB: total, gpu: g, fps: null, tps: null, heapMB: null };
      s.samples.push(x); if (s.samples.length > this.keep) s.samples.shift();
      this.emit('perf', { id: s.id, sample: x });
      if (!pr && d.platform !== 'win32' || (!pr && s.samples.length > 2 && !s.samples.slice(-3).some(z => z.gameAlive))) this.stop(s.id);   // процесс исчез → останавливаемся
    } finally { s.busy = false; }
  }
  snapshot(id) { const s = this.sessions.get(id); return s ? { alive: s.alive, pid: s.pid, startedAt: s.startedAt, allocMB: s.allocMB, samples: s.samples.slice(), summary: this.summary(id), advice: advise(s.samples, s.allocMB) } : null; }
  // Итоги по сессии: среднее и пик считаются только по тем замерам, где значение есть
  summary(id) {
    const s = this.sessions.get(id); if (!s) return null;
    const agg = k => { const v = s.samples.map(x => x[k]).filter(x => x != null); return v.length ? { avg: v.reduce((a, b) => a + b, 0) / v.length, max: Math.max(...v), n: v.length } : null; };
    return { samples: s.samples.length, gameCpu: agg('gameCpu'), gameRamMB: agg('gameRamMB'), sysCpu: agg('sysCpu') };
  }
}

// Советы только по реальным данным: если данных нет — совета нет (а не «всё хорошо»)
function advise(samples, allocMB) {
  const out = [], last = samples.slice(-5), v = k => last.map(x => x[k]).filter(x => x != null);
  const ram = v('gameRamMB'), cpu = v('gameCpu'), free = last.map(x => x.sysRamTotalMB != null ? 1 - x.sysRamUsedMB / x.sysRamTotalMB : null).filter(x => x != null);
  if (allocMB && ram.length >= 3 && ram.every(x => x > allocMB * 0.95)) out.push({ code: 'ramNearLimit', rss: Math.round(Math.max(...ram)), alloc: allocMB });
  if (free.length >= 3 && free.every(x => x < 0.08)) out.push({ code: 'sysRamLow', freePct: Math.round(Math.min(...free) * 100) });
  if (cpu.length >= 4 && cpu.every(x => x > 90)) out.push({ code: 'cpuHigh', cpu: Math.round(Math.min(...cpu)) });
  return out;
}
module.exports = { Monitor, advise, parseProcStat, parseStatm, parsePs, parsePsTime, parseWin, parseNvidia, procTimes, defaults };
