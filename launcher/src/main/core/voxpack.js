'use strict';
// Voxlin Pack — ресурс-пак для самой игры: на главном экране вместо MINECRAFT надпись VOXLIN. Остальные текстуры игры не трогаются.
// Этап 1: сборка пака (zip) под версию игры. Подключение к сборкам и переключатель — отдельный этап.
const fs = require('fs'), path = require('path'), U = require('./util');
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

function mcmeta(mc) {
  const f = packFormat(mc); if (f == null) return null;
  const desc = '§5Voxlin§r Launcher';
  const pack = { pack_format: f, description: desc };
  if (f >= 18) pack.supported_formats = { min_inclusive: 1, max_inclusive: 999 };   // новые версии загружают пак без предупреждения «несовместим»
  return JSON.stringify({ pack }, null, 1);
}
// -> Buffer zip или null, если для версии пак не делается
function build(mc) {
  const meta = mcmeta(mc); if (!meta) return null;
  const logo = fs.readFileSync(path.join(ART, singleLogo(mc) ? 'logo_single.png' : 'logo_split.png'));
  return U.writeZip([
    { name: 'pack.mcmeta', data: Buffer.from(meta, 'utf8') },
    { name: 'pack.png', data: fs.readFileSync(path.join(ART, 'pack.png')) },
    { name: 'assets/minecraft/textures/gui/title/minecraft.png', data: logo },
  ]);
}
// Кладёт пак в <gameDir>/resourcepacks. Перезаписывает только свой файл. -> true/false
function install(gameDir, mc) {
  const z = build(mc); if (!z) return false;
  const d = path.join(gameDir, 'resourcepacks'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, NAME), z); return true;
}
module.exports = { NAME, packFormat, singleLogo, mcmeta, build, install };
