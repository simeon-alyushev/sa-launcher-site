'use strict';
// Voxlin Pack — ресурс-пак для самой игры: на главном экране вместо MINECRAFT надпись VOXLIN. Остальные текстуры игры не трогаются.
// Этап 1: сборка пака (zip) под версию игры. Подключение к сборкам и переключатель — отдельный этап.
const fs = require('fs'), path = require('path'), U = require('./util'), PNG = require('./png');
const ART = path.join(__dirname, '..', 'assets', 'voxpack');
const NAME = 'VoxlinPack.zip';

// версия игры → pack_format (по таблице Minecraft Wiki, до 1.21.8). Для более новых — последний известный + широкий диапазон
const FORMATS = [['1.6.1', 1], ['1.9', 2], ['1.11', 3], ['1.13', 4], ['1.15', 5], ['1.16.2', 6], ['1.17', 7], ['1.18', 8], ['1.19', 9], ['1.19.3', 12], ['1.19.4', 13],
  ['1.20', 15], ['1.20.2', 18], ['1.20.3', 22], ['1.20.5', 32], ['1.21', 34], ['1.21.2', 42], ['1.21.4', 46], ['1.21.5', 55], ['1.21.6', 63], ['1.21.7', 64]];
const parse = v => { const m = String(v || '').match(/^(\d+)\.(\d+)(?:\.(\d+))?/); return m ? [+m[1], +m[2], +(m[3] || 0)] : null; };
const cmp = (a, b) => { for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0); return 0; };

// null — версия не поддерживается (снапшоты, альфа/бета, до 1.6.1): пак для них не делаем, чтобы не сломать игру
function packFormat(mc) {
  const v = parse(mc); if (!v || v[0] !== 1 || /snapshot|pre|rc|[a-z]\d{2}[a-z]/i.test(String(mc))) return null;
  let f = null; for (const [s, n] of FORMATS) if (cmp(v, parse(s)) >= 0) f = n;
  return f;
}
// Логотип: с 1.21 — одна строка 256x64, раньше — две половины в текстуре 256x256
const singleLogo = mc => cmp(parse(mc), [1, 21, 0]) >= 0;

// Спрайтовый GUI появился в 1.20.2 (pack_format 18)
const spriteGui = mc => (packFormat(mc) || 0) >= 18;

function mcmeta(mc) {
  const f = packFormat(mc); if (f == null) return null;
  const desc = '§5Voxlin§r Launcher';
  const pack = { pack_format: f, description: desc };
  if (f >= 18) pack.supported_formats = { min_inclusive: 1, max_inclusive: 999 };   // новые версии загружают пак без предупреждения «несовместим»
  return JSON.stringify({ pack }, null, 1);
}
// -> Buffer zip или null, если для версии пак не делается
// Старый GUI (до 1.20.2): кнопки лежат в widgets.png вместе с панелью предметов и т.п. Берём ОРИГИНАЛ из клиента игры и перекрашиваем только три кнопки
// (отключённая, обычная, наведённая — 200x20 в точках y=46/66/86), остальное остаётся как есть. clientJar — Buffer jar или null.
function legacyWidgets(clientJar) {
  try {
    if (!clientJar) return null; const orig = U.readZip(clientJar).read('assets/minecraft/textures/gui/widgets.png'); if (!orig) return null;
    const img = PNG.decode(orig); if (!img || img.w !== 256 || img.h !== 256) return null;   // нестандартная текстура — не трогаем
    for (const [n, y] of [['button_disabled', 46], ['button', 66], ['button_highlighted', 86]]) {
      const b0 = PNG.decode(fs.readFileSync(path.join(ART, n + '.png'))), b = b0 && { w: b0.w, h: 20, data: b0.data.subarray(0, b0.w * 20 * 4) }; if (!b || !PNG.blit(img, b, 0, y)) return null;
    }
    return PNG.encode(img);
  } catch (_) { return null; }
}
function build(mc, clientJar) {
  const meta = mcmeta(mc); if (!meta) return null;
  const logo = fs.readFileSync(path.join(ART, singleLogo(mc) ? 'logo_single.png' : 'logo_split.png'));
  const files = [
    { name: 'pack.mcmeta', data: Buffer.from(meta, 'utf8') },
    { name: 'pack.png', data: fs.readFileSync(path.join(ART, 'pack.png')) },
    { name: 'assets/minecraft/textures/gui/title/minecraft.png', data: logo },
  ];
  if (spriteGui(mc)) {   // 1.20.2+: кнопки — отдельные спрайты. Рамку растяжки (nine_slice) задаём так же, как в самой игре
    const gui = { type: 'nine_slice', width: 200, height: 20, border: 3 };
    for (const n of ['button', 'button_highlighted', 'button_disabled']) {
      // наведённая кнопка анимирована: 8 кадров 200x20 друг под другом, плавная пульсация (interpolate)
      const meta = n === 'button_highlighted' ? { gui: { scaling: gui }, animation: { width: 200, height: 20, frametime: 3, interpolate: true } } : { gui: { scaling: gui } };
      files.push({ name: 'assets/minecraft/textures/gui/sprites/widget/' + n + '.png', data: fs.readFileSync(path.join(ART, n + '.png')) });
      files.push({ name: 'assets/minecraft/textures/gui/sprites/widget/' + n + '.png.mcmeta', data: Buffer.from(JSON.stringify(meta)) });
    }
  } else { const w = legacyWidgets(clientJar); if (w) files.push({ name: 'assets/minecraft/textures/gui/widgets.png', data: w }); }   // до 1.20.2 — перекрашенные кнопки из оригинального widgets.png
  return U.writeZip(files);
}
// Кладёт пак в <gameDir>/resourcepacks. Перезаписывает только свой файл. -> true/false
function install(gameDir, mc, clientJar) {
  const z = build(mc, clientJar); if (!z) return false;
  const d = path.join(gameDir, 'resourcepacks'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, NAME), z); return true;
}
const ENTRY = 'file/' + NAME;
// options.txt: resourcePacks:["vanilla","file/..."] — последний в списке имеет высший приоритет. Правим ТОЛЬКО эту строку и только наш пункт.
function setEntry(gameDir, on, loader) {
  const f = path.join(gameDir, 'options.txt'); let lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean) : [];
  const i = lines.findIndex(l => l.startsWith('resourcePacks:')); let list = null;
  if (i >= 0) { try { list = JSON.parse(lines[i].slice(14)); } catch (_) { return false; } if (!Array.isArray(list)) return false; }   // непонятный формат — не трогаем
  const had = !!list && list.includes(ENTRY);
  if (on && !had) { list = list || (loader === 'fabric' ? ['vanilla', 'fabric'] : ['vanilla']); list.push(ENTRY); }
  else if (!on && had) list = list.filter(x => x !== ENTRY);
  else return false;
  const line = 'resourcePacks:' + JSON.stringify(list);
  if (i >= 0) lines[i] = line; else lines.push(line);
  fs.mkdirSync(gameDir, { recursive: true }); fs.writeFileSync(f, lines.join('\n') + '\n'); return true;
}
// Пак ставится ВСЕГДА (лежит в resourcepacks и виден в игре в списке паков). on — ещё и включается по умолчанию;
// off — файл остаётся, options.txt не трогаем (игрок может включить пак в игре сам). Любая ошибка не мешает запуску.
function apply(gameDir, mc, loader, on, jarPath) {
  try { let jar = null; if (jarPath) try { jar = fs.readFileSync(jarPath); } catch (_) {}
    if (!install(gameDir, mc, jar)) return false; if (on) setEntry(gameDir, true, loader); return true; } catch (_) { return false; }
}
// Выключатель в лаунчере сняли: убираем наш пункт из options.txt (файл пака остаётся установленным)
function disable(gameDir) { try { return setEntry(gameDir, false); } catch (_) { return false; } }
module.exports = { legacyWidgets, spriteGui, NAME, ENTRY, setEntry, apply, disable, packFormat, singleLogo, mcmeta, build, install };
