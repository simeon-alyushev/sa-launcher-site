'use strict';
// Статическая проверка совместимости модов с версией Minecraft — без запуска игры.
// Читает fabric.mod.json / quilt.mod.json / mods.toml внутри jar и сверяет:
//   • для какой версии Minecraft сделан мод (wrongmc);
//   • есть ли нужные моды-зависимости (missing; только Fabric/Quilt);
//   • нет ли двух копий одного мода (dup).
// Ничего не меняет на диске — только возвращает список проблем. Чинит их Instances.smartRepair().
const fs = require('fs');
const path = require('path');
const U = require('./util');

// ---- версии Minecraft: «1.20.1», «26.1», «1.21.4-pre1»… ----
function parseVer(v) {
  const s = String(v == null ? '' : v).trim().replace(/^v/i, '');
  const m = s.match(/^(\d+(?:\.\d+)*)(.*)$/);
  if (!m) return null;
  const tag = (m[2].match(/^[-+]?(pre|rc|snapshot|alpha|beta)[.\-]?(\d+)?/i) || []);
  return { n: m[1].split('.').map(Number), pre: !!tag[1] || /^[-+]\d*w\d/i.test(m[2]), pl: ({ alpha: 0, beta: 1, snapshot: 1, pre: 1, rc: 2 })[(tag[1] || '').toLowerCase()] || 0, pn: +(tag[2] || 0) };
}
function cmpVer(a, b) {
  const x = parseVer(a), y = parseVer(b); if (!x || !y) return 0;
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) { const d = (x.n[i] || 0) - (y.n[i] || 0); if (d) return d < 0 ? -1 : 1; }
  if (x.pre !== y.pre) return x.pre ? -1 : 1;
  if (x.pre) { if (x.pl !== y.pl) return x.pl < y.pl ? -1 : 1; if (x.pn !== y.pn) return x.pn < y.pn ? -1 : 1; }      // beta.4 новее beta.2, rc новее beta
  return 0;
}

// ---- Fabric / Quilt: предикаты версий («>=1.20 <1.21», «1.20.x», «~1.20.1», «*», массив = ИЛИ) ----
function matchOne(pred, mc) {
  const p = String(pred).trim(); if (!p || p === '*') return true;
  if (p.includes('||')) return p.split('||').some(x => matchOne(x, mc));          // «>=1.20 <1.20.2 || 1.21.x» — это ИЛИ, а не два условия сразу
  for (const part of p.split(/\s+/)) {
    let m;
    if (part === '*') continue;
    if ((m = part.match(/^(>=|<=|>|<|=)?\s*(.+)$/))) {
      const op = m[1] || '=', v = m[2];
      if (/[xX*]$/.test(v) && !m[1]) {                                  // «1.20.x»
        const base = v.replace(/\.?[xX*]$/, ''), a = parseVer(base), t = parseVer(mc); if (!a || !t) continue;
        for (let i = 0; i < a.n.length; i++) if ((t.n[i] || 0) !== a.n[i]) return false;
        continue;
      }
      if (/^[\^~]/.test(part)) {                                         // ^1.20 → >=1.20 <2 ; ~1.20 → >=1.20 <1.21
        const a = parseVer(part.slice(1)); if (!a) continue;
        const hi = part[0] === '^' ? [a.n[0] + 1] : [a.n[0], (a.n[1] || 0) + 1];
        if (cmpVer(mc, a.n.join('.')) < 0 || cmpVer(mc, hi.join('.')) >= 0) return false; continue;
      }
      if (!parseVer(v) || !parseVer(mc)) continue;                       // непонятное (снапшоты и т.п.) — не блокируем
      const c = cmpVer(mc, v);
      if (op === '>=' && c < 0) return false; if (op === '<=' && c > 0) return false;
      if (op === '>' && c <= 0) return false; if (op === '<' && c >= 0) return false; if (op === '=' && c !== 0) return false;
    }
  }
  return true;
}
function fabricMatch(pred, mc) {
  if (pred == null) return true;
  const list = Array.isArray(pred) ? pred : [pred]; if (!list.length) return true;
  return list.some(x => matchOne(x, mc));
}
// ---- Forge/NeoForge: диапазоны Maven «[1.20,1.21)», «[1.16.5]», «(,1.20]» ----
function forgeMatch(range, mc) {
  const r = String(range || '').trim(); if (!r) return true;
  const sets = r.match(/[\[(][^\])]*[\])]/g);
  if (!sets) return true;                                                 // «1.20.1» без скобок — «рекомендуемая», не строгая
  return sets.some(s => {
    const lo = s[0] === '[', hi = s[s.length - 1] === ']', parts = s.slice(1, -1).split(',').map(x => x.trim());
    if (parts.length === 1) return cmpVer(mc, parts[0]) === 0;
    const [a, b] = parts;
    if (a && (lo ? cmpVer(mc, a) < 0 : cmpVer(mc, a) <= 0)) return false;
    if (b && (hi ? cmpVer(mc, b) > 0 : cmpVer(mc, b) >= 0)) return false;
    return true;
  });
}

// Диапазон версий зависимости Forge (Maven): «[1.0,2.0)», «[1.5,)»; пустой или без скобок — подойдёт любая
function forgeVersionMatch(range, ver) {
  const r = String(range || '').trim(); if (!r || r === '*' || !/[\[(]/.test(r)) return true;
  return forgeMatch(r, ver);
}

// ---- чтение jar ----
const SYSTEM = new Set(['minecraft', 'java', 'fabricloader', 'fabric-loader', 'quilt_loader', 'quilt-loader', 'forge', 'neoforge', 'fml', 'javafml', 'lowcodefml', 'mclanguage', 'mixin']);
// Какие моды принимает загрузчик: Fabric — fabric; Quilt — quilt и fabric; Forge/NeoForge — forge
function inFamily(kind, loader) {
  if (!loader || loader === 'vanilla') return true;
  if (loader === 'fabric') return kind === 'fabric';
  if (loader === 'quilt') return kind === 'quilt' || kind === 'fabric';
  return kind === 'forge';
}
const noBom = s => String(s).replace(/^\uFEFF/, '');
const lowerKeys = o => { const r = {}; for (const [k, v] of Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {})) r[String(k).toLowerCase()] = v; return r; };

// mods.toml / neoforge.mods.toml: несколько [[mods]], зависимости у каждого мода свои ([[dependencies.<modId>]])
function parseForgeToml(text) {
  const blocks = []; let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/^\s+/, '');
    const h = line.match(/^\[\[\s*([^\]]+?)\s*\]\]\s*(?:#.*)?$/);
    if (h) { cur = { name: h[1].replace(/["']/g, ''), kv: {} }; blocks.push(cur); continue; }
    if (line[0] === '[') { cur = null; continue; }
    if (!cur) continue;
    const m = line.match(/^([A-Za-z_][\w\-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s#]+))/);
    if (m) cur.kv[m[1]] = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4];
  }
  const mods = [], deps = {};
  for (const b of blocks) {
    if (b.name === 'mods' && b.kv.modId) mods.push({ id: b.kv.modId, version: b.kv.version });
    else if (b.name.startsWith('dependencies.') && b.kv.modId) {
      const owner = b.name.slice('dependencies.'.length), k = b.kv;
      // NeoForge: type = "required" (по умолчанию), Forge: mandatory = true
      const required = k.type != null ? String(k.type).toLowerCase() === 'required' : k.mandatory != null ? String(k.mandatory) === 'true' : true;
      (deps[owner] = deps[owner] || []).push({ id: k.modId, range: k.versionRange, required, side: String(k.side || 'BOTH').toUpperCase() });
    }
  }
  return { mods, deps };
}

const jarMemo = new Map();   // путь|размер|время изменения -> разобранные метаданные (jar читается один раз, а не при каждой проверке)
function readJar(file) {
  let key = ''; try { const st = fs.statSync(file); key = file + '|' + st.size + '|' + st.mtimeMs; } catch (_) { return { mods: [], provides: [] }; }
  const hit = jarMemo.get(key); if (hit) return hit;
  const out = readJarRaw(file);
  if (jarMemo.size > 800) jarMemo.delete(jarMemo.keys().next().value);
  jarMemo.set(key, out); return out;
}
function readJarRaw(file) {
  let z; try { z = U.readZip(fs.readFileSync(file)); } catch (_) { return { mods: [], provides: [] }; }
  return parseZip(z, 0);
}
// Разбор одного jar. Вложенные jar (META-INF/jars, META-INF/jarjar) тоже читаются: их моды считаются «имеющимися» (provides),
// иначе зависимость, которая лежит внутри самого мода, ложно считалась бы недостающей.
function parseZip(z, depth) {
  const out = { mods: [], provides: [] };
  let b;
  try {
    if ((b = z.read('fabric.mod.json'))) {
      const j = JSON.parse(noBom(b.toString('utf8'))), d = j.depends || {};
      out.mods.push({ kind: 'fabric', id: String(j.id || '').toLowerCase(), version: j.version, name: j.name || j.id, mc: d.minecraft == null ? null : d.minecraft, loaderPred: d.fabricloader != null ? d.fabricloader : d['fabric-loader'], javaPred: d.java != null ? d.java : null, breaks: lowerKeys(j.breaks),
        deps: Object.keys(d).filter(k => !SYSTEM.has(k.toLowerCase())).map(k => ({ id: k.toLowerCase(), pred: d[k] })) });
      for (const p of j.provides || []) out.provides.push(String(typeof p === 'string' ? p : p && p.id).toLowerCase());
    } else if ((b = z.read('quilt.mod.json'))) {
      const q = JSON.parse(noBom(b.toString('utf8'))), l = q.quilt_loader || {}, deps = (l.depends || []).map(x => typeof x === 'string' ? { id: x, versions: '*' } : x);
      const mcd = deps.find(x => x && String(x.id).toLowerCase() === 'minecraft');
      out.mods.push({ kind: 'quilt', id: String(l.id || '').toLowerCase(), version: l.version, name: (l.metadata || {}).name || l.id, mc: mcd ? (mcd.versions == null ? null : mcd.versions) : null,
        deps: deps.filter(x => x && x.id && !SYSTEM.has(String(x.id).toLowerCase()) && !x.optional).map(x => ({ id: String(x.id).toLowerCase(), pred: x.versions == null ? '*' : x.versions })) });
      for (const p of l.provides || []) out.provides.push(String(typeof p === 'string' ? p : p && p.id).toLowerCase());
    }
    for (const n of ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']) if ((b = z.read(n))) {
      const t = parseForgeToml(noBom(b.toString('utf8')));
      let manifest = null;   // версия мода часто задана плейсхолдером «${file.jarVersion}» — тогда берём её из манифеста
      const ver = v => {
        if (v && !/^\$\{/.test(v)) return v;
        if (manifest == null) { try { manifest = ((noBom((z.read('META-INF/MANIFEST.MF') || Buffer.alloc(0)).toString('utf8'))).match(/^Implementation-Version:\s*(\S+)/m) || [])[1] || ''; } catch (_) { manifest = ''; } }
        return manifest || undefined;
      };
      for (const mm of t.mods) {
        const dl = t.deps[mm.id] || [], mcDep = dl.find(d => d.id.toLowerCase() === 'minecraft');
        out.mods.push({ kind: 'forge', id: mm.id.toLowerCase(), version: ver(mm.version), name: mm.id, mc: mcDep ? mcDep.range || null : null,
          deps: dl.filter(d => d.required && d.side !== 'SERVER' && !SYSTEM.has(d.id.toLowerCase())).map(d => ({ id: d.id.toLowerCase(), pred: d.range, forge: true })) });
      }
      break;
    }
  } catch (_) {}
  if (depth < 2) {
    let n = 0;
    for (const en of z.entries) {
      if (n >= 40) break;
      if (!/^META-INF\/(jars|jarjar)\/[^\/]+\.jar$/i.test(en.name) || en.usize > 64 * 1048576) continue;
      n++;
      try { const sub = parseZip(U.readZip(z.data(en)), depth + 1); for (const m of sub.mods) if (m.id) out.provides.push(m.id); out.provides.push(...sub.provides); } catch (_) {}
    }
  }
  return out;
}

// Проверка папки mods. Возвращает { problems, mods }.
//   problems: { type:'wrongmc'|'loaderver'|'javaver'|'conflict'|'depver'|'missing'|'dup', id, file, name, need, by, byFile }
function scan(dir, mcv, loader, ctx = {}) {
  const problems = [], files = [];
  let names = []; try { names = fs.readdirSync(dir).filter(f => /\.jar$/i.test(f)); } catch (_) {}   // отключённые (.disabled) не проверяем
  for (const f of names) files.push({ file: f, ...readJar(path.join(dir, f)) });
  // Если в jar есть моды для нашего загрузчика, чужие (мультилоадерные jar) не учитываем
  const mine = x => { const fam = x.mods.filter(m => inFamily(m.kind, loader)); return fam.length ? fam : x.mods; };
  const have = new Map(), provided = new Set(); let hasFabricApi = false;
  for (const x of files) for (const m of mine(x)) {
    (have.get(m.id) || have.set(m.id, []).get(m.id)).push({ file: x.file, version: m.version, mod: m }); provided.add(m.id);
    if (m.id === 'fabric-api') hasFabricApi = true;
  }
  for (const x of files) for (const p of x.provides) provided.add(p);
  for (const x of files) for (const m of mine(x)) {
    const ok = m.kind === 'forge' ? forgeMatch(m.mc, mcv) : fabricMatch(m.mc, mcv);
    if (!ok) { problems.push({ type: 'wrongmc', id: m.id, file: x.file, name: m.name, need: Array.isArray(m.mc) ? m.mc.join(' | ') : String(m.mc) }); continue; }
    // загрузчик: мод требует более свежий Fabric Loader, чем установлен (на Quilt версия загрузчика другая — не сравниваем)
    if (m.kind === 'fabric' && loader !== 'quilt' && ctx.loaderVersion && m.loaderPred != null && !fabricMatch(m.loaderPred, ctx.loaderVersion)) {
      problems.push({ type: 'loaderver', id: m.id, file: x.file, name: m.name, need: [].concat(m.loaderPred).join(' | '), have: ctx.loaderVersion }); continue;
    }
    // Java: мод требует более новую Java
    if (m.kind === 'fabric' && ctx.java && m.javaPred != null && !fabricMatch(m.javaPred, String(ctx.java))) {
      problems.push({ type: 'javaver', id: m.id, file: x.file, name: m.name, need: [].concat(m.javaPred).join(' | '), have: String(ctx.java) });
    }
    // конфликты: мод объявил, что ломается с другим установленным модом (breaks)
    if (m.kind === 'fabric') for (const [bid, bp] of Object.entries(m.breaks || {})) {
      const other = (have.get(bid) || []).find(o => o.version && fabricMatch(bp, o.version));
      if (other && other.file !== x.file) problems.push({ type: 'conflict', id: m.id, file: x.file, name: m.name, with: bid, withFile: other.file, withVersion: other.version, need: [].concat(bp).join(' | ') });
    }
    if (!inFamily(m.kind, loader)) continue;                                  // мод чужого загрузчика не загрузится совсем — зависимости ему не проверяем
    for (const d of m.deps) {
      if (provided.has(d.id)) {
        const cur = (have.get(d.id) || [])[0];
        const bad = cur && cur.version && /^\d/.test(String(cur.version)) && d.pred != null && !(d.forge ? forgeVersionMatch(d.pred, cur.version) : fabricMatch(d.pred, cur.version));
        if (bad && !problems.some(p => p.type === 'depver' && p.id === d.id && p.byFile === x.file))
          problems.push({ type: 'depver', id: d.id, by: m.id, byFile: x.file, name: m.name, need: [].concat(d.pred).join(' | '), have: cur.version, file: cur.file, soft: !!d.forge });
        continue;
      }
      if (hasFabricApi && /^fabric-/.test(d.id)) continue;               // модули Fabric API лежат внутри fabric-api.jar
      if (!problems.some(p => p.type === 'missing' && p.id === d.id && p.byFile === x.file)) problems.push({ type: 'missing', id: d.id, by: m.id, byFile: x.file, name: m.name, soft: !!d.forge });
    }
  }
  for (const [id, arr] of have) {
    const uniq = [...new Set(arr.map(a => a.file))];
    if (uniq.length > 1 && !SYSTEM.has(id)) problems.push({ type: 'dup', id, files: uniq });
  }
  return { problems, mods: files };
}

module.exports = { cmpVer, fabricMatch, forgeMatch, forgeVersionMatch, parseForgeToml, inFamily, readJar, scan, SYSTEM };
