'use strict';
// Установка и запуск Minecraft: версии, библиотеки, ассеты, natives, аргументы.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const U = require('./util');
const { ensureJava } = require('./java');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
let manifestCache = null;
async function manifest() {
  if (manifestCache && manifestCache.t > Date.now()) return manifestCache.v;
  const v = await U.fetchJSON(MANIFEST);
  manifestCache = { v, t: Date.now() + 10 * 60e3 };
  return v;
}

// ---- правила (rules) ----
function ruleOk(rules, features = {}) {
  if (!rules || !rules.length) return true;
  let ok = false;
  for (const r of rules) {
    let m = true;
    if (r.os) {
      if (r.os.name && r.os.name !== U.OS) m = false;
      if (r.os.arch && r.os.arch !== U.ARCH) m = false;
      if (r.os.version && !new RegExp(r.os.version).test(os.release())) m = false;
    }
    if (r.features) for (const k in r.features) if (!!features[k] !== r.features[k]) m = false;
    if (m) ok = r.action === 'allow';
  }
  return ok;
}

// ---- version.json (+ inheritsFrom) ----
const libKey = l => { const p = l.name.split(':'); return p.length > 3 ? `${p[0]}:${p[1]}:${p[3]}` : `${p[0]}:${p[1]}`; };
function merge(child, parent) {
  const seen = new Set(); const libs = [];
  for (const l of [...(child.libraries || []), ...(parent.libraries || [])]) { const k = libKey(l); if (!seen.has(k)) { seen.add(k); libs.push(l); } }
  const r = { ...parent, ...child, libraries: libs };
  if (parent.arguments || child.arguments) r.arguments = { game: [...((parent.arguments || {}).game || []), ...((child.arguments || {}).game || [])], jvm: [...((parent.arguments || {}).jvm || []), ...((child.arguments || {}).jvm || [])] };
  for (const k of ['assetIndex', 'assets', 'downloads', 'javaVersion', 'logging']) if (!child[k] && parent[k]) r[k] = parent[k];
  delete r.inheritsFrom;
  return r;
}
async function versionJSON(shared, id) {
  const f = path.join(shared, 'versions', id, id + '.json');
  let j;
  if (U.exists(f)) j = JSON.parse(fs.readFileSync(f, 'utf8'));
  else {
    const e = (await manifest()).versions.find(v => v.id === id);
    if (!e) throw new Error('Версия не найдена: ' + id);
    j = await U.fetchJSON(e.url); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(j));
  }
  return j.inheritsFrom ? merge(j, await versionJSON(shared, j.inheritsFrom)) : j;
}

// ---- библиотеки ----
const mavenPath = name => { const [g, a, v, c] = name.split(':'); return `${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}${c ? '-' + c : ''}.jar`; };
function libraryList(vj, shared) {
  const out = [];
  for (const l of vj.libraries) {
    if (!ruleOk(l.rules)) continue;
    const d = l.downloads || {};
    const add = (art, isNative) => out.push({ name: l.name, path: path.join(shared, 'libraries', art.path), url: art.url, sha1: art.sha1, size: art.size, native: isNative, exclude: (l.extract || {}).exclude || [] });
    if (l.natives && l.natives[U.OS]) {
      const k = l.natives[U.OS].replace('${arch}', U.ARCH === 'x86' ? '32' : '64');
      const a = (d.classifiers || {})[k]; if (a) add(a, true);
      if (d.artifact && d.artifact.path) add(d.artifact, false);
      continue;
    }
    if (d.artifact) add(d.artifact, /:natives-/.test(l.name) && !!l.extract);
    else add({ path: mavenPath(l.name), url: (l.url || 'https://libraries.minecraft.net/').replace(/\/?$/, '/') + mavenPath(l.name) }, false);
  }
  return out;
}

// ---- установка клиента ----
async function installGame(shared, id, progress = () => {}) {
  const vj = await versionJSON(shared, id);
  const jar = path.join(shared, 'versions', id, id + '.jar');
  const cj = vj.downloads && vj.downloads.client;
  if (cj) await U.download(cj.url, jar, { sha1: cj.sha1, size: cj.size });
  // библиотеки
  const libs = libraryList(vj, shared); let n = 0;
  await U.pool(libs, 10, async l => { if (l.url) await U.download(l.url, l.path, { sha1: l.sha1, size: l.size }); else if (!U.exists(l.path)) throw new Error('Нет библиотеки ' + l.name); progress('Libraries', ++n / libs.length); });
  // ассеты
  const ai = vj.assetIndex;
  if (ai) {
    const idx = path.join(shared, 'assets', 'indexes', ai.id + '.json');
    await U.download(ai.url, idx, { sha1: ai.sha1 });
    const aj = JSON.parse(fs.readFileSync(idx, 'utf8')), objs = Object.values(aj.objects);
    let k = 0;
    await U.pool(objs, 16, async o => {
      const h = o.hash, sub = h.slice(0, 2);
      await U.download(`https://resources.download.minecraft.net/${sub}/${h}`, path.join(shared, 'assets', 'objects', sub, h), { sha1: h, size: o.size });
      if (++k % 40 === 0 || k === objs.length) progress('Assets', k / objs.length);
    });
    legacyAssets(shared, aj);
  }
  return vj;
}

// ---- выбор Java для старых и новых версий ----
// У многих старых версий (до 1.6 и альфа/бета) в version.json нет javaVersion. Раньше тогда бралась самая новая Java (gamma = 17/21),
// на которой старые версии не запускаются. Теперь Java выбирается по версии игры.
const COMPONENT = { 8: 'jre-legacy', 16: 'java-runtime-alpha', 17: 'java-runtime-gamma', 21: 'java-runtime-delta' };
const isOldType = vj => /^old_(alpha|beta)$/.test(String(vj && vj.type || '')) || /^(a|b|c|inf|rd|in)[-\d]/i.test(String((vj && vj.id) || ''));
function neededJava(vj, mcId) {
  const jv = vj && vj.javaVersion; if (jv && +jv.majorVersion) return +jv.majorVersion;
  if (isOldType(vj)) return 8;
  return require('./boost').guessJava(mcId || (vj && vj.id));
}
function javaComponent(vj, mcId) { const jv = vj && vj.javaVersion; return (jv && jv.component) || COMPONENT[neededJava(vj, mcId)] || 'java-runtime-gamma'; }
// «java version "1.8.0_392"», «openjdk version "17.0.9"», «openjdk 21.0.1 2023-10-17» → 8 / 17 / 21
function parseJavaVersion(txt) {
  const m = /version\s+"?(\d+)(?:\.(\d+))?/i.exec(String(txt)) || /^\s*(?:openjdk|java)\s+(\d+)(?:\.(\d+))?/im.exec(String(txt)); if (!m) return null;
  const a = +m[1]; return a === 1 && m[2] ? +m[2] : a;
}
const probeCache = new Map();
function javaMajorOf(bin, run = null) {
  if (probeCache.has(bin)) return probeCache.get(bin);
  let out = ''; try { out = (run || ((b) => { const r = require('child_process').spawnSync(b, ['-version'], { encoding: 'utf8', timeout: 5000, windowsHide: true }); return (r.stderr || '') + (r.stdout || ''); }))(bin); } catch (_) {}
  const v = parseJavaVersion(out); if (v != null) probeCache.set(bin, v); return v;
}
// Своя Java подходит, если не старее требуемой, а для эпохи LaunchWrapper (≤1.12 и альфа/бета) — не новее 8 (Java 9+ там ломает загрузчик классов).
// Возвращает { ok, reason }. Если версию своей Java узнать не удалось, ей доверяем (как раньше).
function judgeCustomJava(bin, vj, mcId, probe = javaMajorOf) {
  const need = neededJava(vj, mcId), have = probe(bin); if (have == null) return { ok: true, need, have: null };
  const m = /^1\.(\d+)/.exec(String(mcId || '')), minor = m ? +m[1] : 99, legacyEra = isOldType(vj) || minor <= 12 || /launchwrapper/i.test(String(vj && vj.mainClass));
  if (have < need) return { ok: false, reason: 'old', need, have };
  if (need <= 8 && have > 8 && legacyEra) return { ok: false, reason: 'new', need, have };
  return { ok: true, need, have };
}

// Старые версии (до 1.7) читают звуки и ресурсы не из objects/, а из обычных папок: assets/virtual/legacy (virtual) или <игра>/resources (map_to_resources).
// Копируем из objects по именам из индекса. gameDir для map_to_resources передаёт launch().
function legacyAssets(shared, aj, gameDir) {
  if (!aj || (!aj.virtual && !aj.map_to_resources)) return;
  const root = aj.map_to_resources && gameDir ? path.join(gameDir, 'resources') : aj.virtual ? path.join(shared, 'assets', 'virtual', 'legacy') : null; if (!root) return;
  for (const [name, o] of Object.entries(aj.objects || {})) {
    const norm = path.normalize(name); if (norm.startsWith('..') || path.isAbsolute(norm)) continue;               // имя из индекса не должно выходить из папки
    const dest = path.join(root, norm), src = path.join(shared, 'assets', 'objects', o.hash.slice(0, 2), o.hash);
    if (!fs.existsSync(src)) continue; try { if (fs.existsSync(dest) && fs.statSync(dest).size === o.size) continue; fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); } catch (_) {}
  }
}

// ---- аргументы ----
function flatten(list, features) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') out.push(a);
    else if (ruleOk(a.rules, features)) out.push(...[].concat(a.value));
  }
  return out;
}
const fill = (s, m) => s.replace(/\$\{([^}]+)\}/g, (x, k) => (k in m ? m[k] : x));

/**
 * Запуск. inst — объект экземпляра, account — {p,name,id,accessToken}, opts: {shared, instDir, versionId, javaPath, memory, jvmArgs, log, onExit}
 */
async function launch({ shared, instDir, versionId, inst, account, settings, progress, log, onExit, quick }) {
  const vj = await installGame(shared, versionId, progress);
  const gameDir = path.join(instDir, '.minecraft'); fs.mkdirSync(gameDir, { recursive: true });
  try { const ai = vj.assetIndex; if (ai) { const idx = path.join(shared, 'assets', 'indexes', ai.id + '.json'); if (fs.existsSync(idx)) { const aj = JSON.parse(fs.readFileSync(idx, 'utf8')); if (aj.virtual || aj.map_to_resources) legacyAssets(shared, aj, gameDir); } } } catch (_) {}
  let java = inst.javaPath || settings.javaPath;
  const need = neededJava(vj, inst.mc);
  if (java && U.exists(java) && !inst.javaForce) {
    const j = judgeCustomJava(java, vj, inst.mc);
    if (!j.ok) { log(`Своя Java (${java}) — версия ${j.have}, а для ${inst.mc} нужна ${j.reason === 'old' ? 'Java ' + j.need + ' или новее' : 'Java ' + j.need}. Использую подходящую Java от Mojang (чтобы запретить замену, включите «Всегда использовать мою Java» в настройках сборки).`); java = ''; }
  }
  if (!java || !U.exists(java)) java = await ensureJava(shared, javaComponent(vj, inst.mc), progress);

  const libs = libraryList(vj, shared);
  const nativesDir = path.join(instDir, 'natives'); U.rmrf(nativesDir); fs.mkdirSync(nativesDir, { recursive: true });
  for (const l of libs) {
    if (!l.native || !U.exists(l.path)) continue;
    try { U.extractZip(fs.readFileSync(l.path), nativesDir, n => !n.startsWith('META-INF/') && !l.exclude.some(e => n.startsWith(e)) && /\.(dll|so|dylib|jnilib)$/i.test(n)); } catch (_) {}
  }
  const cp = [...new Set(libs.filter(l => !l.native).map(l => l.path)), path.join(shared, 'versions', versionId, versionId + '.jar')];
  const sep = path.delimiter;
  // SA Boost: пресет подбирает память/флаги только там, где пользователь не задал свои значения вручную
  let bp = null;
  if (inst.boost) { try { const B = require('./boost'); bp = B.plan(inst.boost, { ...B.hardware(), java: need, loader: inst.loader }); log(`SA Boost [${inst.boost}]: ${bp.mem} MB, ${bp.gc}, Java ${bp.java}`); } catch (_) {} }
  const mem = inst.memory || (bp && bp.mem) || (settings.autoMem ? Math.max(2048, Math.min(8192, Math.floor(U.totalMemMB() * 0.5 / 512) * 512)) : (settings.memory || 4096));
  const map = {
    auth_player_name: account.name, version_name: versionId, game_directory: gameDir, assets_root: path.join(shared, 'assets'), assets_index_name: (vj.assetIndex || {}).id || vj.assets,
    auth_uuid: account.id, auth_access_token: account.accessToken || '0', clientid: '', auth_xuid: '', user_type: account.p === 'ms' ? 'msa' : 'mojang', version_type: vj.type || 'release',
    natives_directory: nativesDir, launcher_name: 'SA-Launcher', launcher_version: U.VERSION, classpath: cp.join(sep), library_directory: path.join(shared, 'libraries'), classpath_separator: sep,
    user_properties: '{}', resolution_width: '854', resolution_height: '480', game_assets: path.join(shared, 'assets', 'virtual', 'legacy'), auth_session: account.accessToken || '0'
  };
  let jvm = vj.arguments ? flatten(vj.arguments.jvm) : ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'];
  if (!jvm.includes('-cp') && !jvm.some(a => a.includes('${classpath}'))) jvm.push('-cp', '${classpath}');
  if (!jvm.some(a => a.includes('java.library.path'))) jvm.unshift('-Djava.library.path=${natives_directory}');
  if (!vj.arguments && !jvm.some(a => a.includes('log4j2.formatMsgNoLookups'))) jvm.push('-Dlog4j2.formatMsgNoLookups=true');   // старый формат version.json (до 1.13): защита от Log4Shell
  const game = vj.arguments ? flatten(vj.arguments.game, {}) : (vj.minecraftArguments || '').split(' ').filter(Boolean);
  const extra = [];
  if (account.p === 'ely') extra.push(`-javaagent:${await require('./ely').ensureInjector(shared, log)}=ely.by`);   // аккаунты Ely.by
  const user = ((inst.jvmArgs || (bp && bp.flags) || settings.jvmArgs || (settings.aikar ? require('./instances').AIKAR : '')) + '').split(/\s+/).filter(Boolean);
  const gameExtra = [];
  const W = parseInt(inst.width || settings.width) || 0, H = parseInt(inst.height || settings.height) || 0;
  if (inst.fullscreen || (settings.fullscreen && !inst.width)) gameExtra.push('--fullscreen'); else if (W && H) gameExtra.push('--width', String(W), '--height', String(H));
  if (!quick && inst.autoJoin) quick = { server: inst.autoJoin };           // «Подключаться к серверу при запуске»
  if (quick) {
    const m = String(inst.mc).match(/^(\d+)\.(\d+)/); const modern = m && (+m[1] > 1 || +m[2] >= 20);
    if (quick.server) { if (modern) gameExtra.push('--quickPlayMultiplayer', quick.server); else { const [h, pt] = quick.server.split(':'); gameExtra.push('--server', h); if (pt) gameExtra.push('--port', pt); } }
    else if (quick.world && modern) gameExtra.push('--quickPlaySingleplayer', quick.world);
  }
  const xms = Math.min(mem, parseInt(inst.minMemory) || (bp && bp.xms) || 512);
  const args = [`-Xmx${mem}m`, `-Xms${xms}m`, ...extra, ...user, ...jvm.map(a => fill(a, map)), vj.mainClass, ...game.map(a => fill(a, map)), ...gameExtra];

  log(`$ ${java} ${args.map(a => a === account.accessToken ? '***' : a).join(' ').slice(0, 600)}…`);
  // Переменные окружения (по строке KEY=VALUE), команда-обёртка (например gamemoderun) и команды до/после игры — как в Prism.
  const env = { ...process.env };
  String(inst.envVars || '').split(/\r?\n/).slice(0, 50).forEach(l => { const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(l); if (m) env[m[1]] = m[2].trim().slice(0, 500); });
  const hookEnv = { ...env, INST_ID: path.basename(instDir), INST_NAME: String(inst.name || ''), INST_DIR: instDir, INST_MC_DIR: gameDir, INST_MC_VER: String(inst.mc || ''), INST_JAVA: java };
  const hook = (cmd, wait) => new Promise(res => {
    if (!String(cmd || '').trim()) return res();
    log('$ ' + cmd); let done = false; const fin = () => { if (!done) { done = true; res(); } };
    try { const h = spawn(cmd, { cwd: gameDir, shell: true, windowsHide: true, env: hookEnv }); const p = d => d.toString().split(/\r?\n/).filter(Boolean).forEach(l => log(l)); h.stdout.on('data', p); h.stderr.on('data', p); h.on('exit', fin); h.on('error', e => { log('ERROR ' + e.message); fin(); }); if (wait) setTimeout(() => { try { h.kill(); } catch (_) {} fin(); }, 60000); else fin(); } catch (e) { log('ERROR ' + e.message); fin(); }
  });
  await hook(inst.preLaunch, true);
  const wrap = String(inst.wrapper || '').trim().split(/\s+/).filter(Boolean);
  const child = wrap.length ? spawn(wrap[0], [...wrap.slice(1), java, ...args], { cwd: gameDir, windowsHide: true, env }) : spawn(java, args, { cwd: gameDir, windowsHide: true, env });
  const pipe = d => d.toString().split(/\r?\n/).filter(Boolean).forEach(l => log(l));
  child.stdout.on('data', pipe); child.stderr.on('data', pipe);
  child.on('exit', code => { hook(inst.postExit, false); onExit(code); });
  child.on('error', e => { log('ERROR ' + e.message); onExit(-1); });
  return child;
}

module.exports = { manifest, versionJSON, installGame, launch, ruleOk, libraryList, flatten, fill, merge, neededJava, javaComponent, parseJavaVersion, javaMajorOf, judgeCustomJava, legacyAssets, isOldType };
