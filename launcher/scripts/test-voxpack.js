// Voxlin Pack: версии → pack_format, макет логотипа, содержимое zip.   node scripts/test-voxpack.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const P = require('../src/main/core/voxpack');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const T = { '1.8.9': 1, '1.12.2': 3, '1.14.4': 4, '1.16.5': 6, '1.18.2': 8, '1.19.2': 9, '1.19.4': 13, '1.20.1': 15, '1.20.4': 22, '1.20.6': 32, '1.21': 34, '1.21.1': 34, '1.21.4': 46, '1.21.8': 64 };
for (const [v, f] of Object.entries(T)) ok(P.packFormat(v) === f, v + ' → ' + P.packFormat(v));
for (const v of ['b1.7.3', 'a1.0', '1.5.2', '23w31a', '1.21-pre1', '1.20-rc1', '', null, 'garbage']) ok(P.packFormat(v) === null, 'без пака: ' + v);
ok(!P.singleLogo('1.20.4') && P.singleLogo('1.21') && P.singleLogo('1.21.4'), 'макет логотипа по версии');
ok(JSON.parse(P.mcmeta('1.16.5')).pack.supported_formats === undefined, 'старые без supported_formats');
ok(JSON.parse(P.mcmeta('1.21.1')).pack.supported_formats.max_inclusive >= 99, 'новые с диапазоном');
ok(P.build('1.5.2') === null && P.mcmeta('b1.7.3') === null, 'неподдерживаемое не собирается');
// читаем свой zip (central directory) и проверяем состав
function entries(zip) {
  const out = {}; let eocd = zip.length - 22; while (zip.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const cnt = zip.readUInt16LE(eocd + 10); let p = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < cnt; i++) {
    const meth = zip.readUInt16LE(p + 10), csz = zip.readUInt32LE(p + 20), nl = zip.readUInt16LE(p + 28), el = zip.readUInt16LE(p + 30), cl = zip.readUInt16LE(p + 32), off = zip.readUInt32LE(p + 42), name = zip.toString('utf8', p + 46, p + 46 + nl);
    const lnl = zip.readUInt16LE(off + 26), lel = zip.readUInt16LE(off + 28), raw = zip.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csz);
    out[name] = meth === 8 ? zlib.inflateRawSync(raw) : raw; p += 46 + nl + el + cl;
  }
  return out;
}
const png = b => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20), sig: b.subarray(0, 8).toString('hex') });
const old = entries(P.build('1.20.1')), neu = entries(P.build('1.21.4'));
ok(Object.keys(old).sort().join() === 'assets/minecraft/textures/gui/title/minecraft.png,pack.mcmeta,pack.png', '1.20.1: только логотип + мета (кнопки старого GUI — позже)');
const B = 'assets/minecraft/textures/gui/sprites/widget/', want = ['button', 'button_highlighted', 'button_disabled'].flatMap(n => [B + n + '.png', B + n + '.png.mcmeta']);
ok(Object.keys(neu).sort().join() === ['assets/minecraft/textures/gui/title/minecraft.png', 'pack.mcmeta', 'pack.png', ...want].sort().join(), '1.21.4: логотип + три спрайта кнопок с mcmeta');
ok(JSON.parse(neu[B + 'button.png.mcmeta']).gui.scaling.border === 3 && png(neu[B + 'button.png']).w === 200 && png(neu[B + 'button.png']).h === 20, 'кнопка 200x20, рамка 3');
ok(!P.spriteGui('1.20.1') && P.spriteGui('1.20.2') && P.spriteGui('1.21.8') && !P.spriteGui('b1.7.3'), 'спрайтовый GUI с 1.20.2');
for (const e of [old, neu]) { ok(png(e['pack.png']).sig === '89504e470d0a1a0a', 'pack.png — PNG'); }
const lo = png(old['assets/minecraft/textures/gui/title/minecraft.png']), ln = png(neu['assets/minecraft/textures/gui/title/minecraft.png']);
ok(lo.w === 256 && lo.h === 256, 'старый макет 256x256'); ok(ln.w === 256 && ln.h === 64, 'новый макет 256x64');
ok(JSON.parse(old['pack.mcmeta']).pack.pack_format === 15, 'mcmeta 1.20.1');
// установка: пишет только свой файл, чужие паки не трогает
const g = fs.mkdtempSync(path.join(os.tmpdir(), 'vox-pack-')); fs.mkdirSync(path.join(g, 'resourcepacks')); fs.writeFileSync(path.join(g, 'resourcepacks', 'other.zip'), 'x');
ok(P.install(g, '1.20.1') && fs.existsSync(path.join(g, 'resourcepacks', P.NAME)) && fs.readFileSync(path.join(g, 'resourcepacks', 'other.zip'), 'utf8') === 'x', 'install');
ok(P.install(g, 'b1.7.3') === false, 'install для неподдерживаемой версии — ничего не делает');
// этап 2: options.txt
const rd = d => fs.readFileSync(path.join(d, 'options.txt'), 'utf8'), mk = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vox-opt-')); if (t != null) fs.writeFileSync(path.join(d, 'options.txt'), t); return d; };
let d = mk('fov:70.0\nresourcePacks:["vanilla","file/Other.zip"]\nlang:ru_ru\n');
ok(P.apply(d, '1.20.1', 'vanilla', true) && /resourcePacks:\["vanilla","file\/Other.zip","file\/VoxlinPack.zip"\]/.test(rd(d)) && rd(d).includes('fov:70.0') && rd(d).includes('lang:ru_ru'), 'включён последним, остальное цело');
P.apply(d, '1.20.1', 'vanilla', true); ok((rd(d).match(/VoxlinPack/g) || []).length === 1, 'повтор не дублирует');
ok(P.disable(d) && !rd(d).includes('Voxlin') && rd(d).includes('file/Other.zip') && fs.existsSync(path.join(d, 'resourcepacks', P.NAME)), 'снятие включения убирает только наш пункт, файл пака остаётся');
ok(P.disable(d) === false, 'повторное снятие — без изменений');
d = mk('fov:70.0\n'); ok(P.apply(d, '1.20.1', 'vanilla', false) && fs.existsSync(path.join(d, 'resourcepacks', P.NAME)) && rd(d) === 'fov:70.0\n', 'выкл: пак установлен, options.txt не тронут');
d = mk(null); ok(P.apply(d, '1.20.1', 'fabric', true) && rd(d).trim() === 'resourcePacks:["vanilla","fabric","file/VoxlinPack.zip"]', 'нет options.txt — создаётся с fabric');
d = mk('resourcePacks:[кривой'); const before = rd(d); P.apply(d, '1.20.1', 'vanilla', true); ok(rd(d) === before, 'непонятный формат options.txt не трогаем');
d = mk('fov:70.0\n'); P.apply(d, '1.16.5', 'vanilla', true); ok(rd(d).includes('fov:70.0') && rd(d).includes('resourcePacks:["vanilla","file/VoxlinPack.zip"]'), 'нет строки resourcePacks — добавляется');
d = mk(null); ok(P.apply(d, 'b1.7.3', 'vanilla', true) === false && !fs.existsSync(path.join(d, 'options.txt')), 'неподдерживаемая версия — ничего');
console.log('voxpack: ok (' + n + ')');
