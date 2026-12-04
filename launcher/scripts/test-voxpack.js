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
const an = JSON.parse(neu[B + 'button_highlighted.png.mcmeta']).animation, hl = png(neu[B + 'button_highlighted.png']);
ok(an && an.width === 200 && an.height === 20 && an.interpolate === true && hl.w === 200 && hl.h === 20 * 8 && !JSON.parse(neu[B + 'button.png.mcmeta']).animation, 'наведённая анимирована: 8 кадров 200x20, остальные статичны');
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
// этап 3b: старый GUI — перекрашиваем только кнопки в оригинальном widgets.png из «клиента»
const PNG = require('../src/main/core/png'), U = require('../src/main/core/util');
const fake = { w: 256, h: 256, data: Buffer.alloc(256 * 256 * 4) }; for (let i = 0; i < 256 * 256; i++) { fake.data[i * 4] = i & 255; fake.data[i * 4 + 1] = (i >> 8) & 255; fake.data[i * 4 + 2] = 77; fake.data[i * 4 + 3] = 255; }
const rt = PNG.decode(PNG.encode(fake)); ok(rt && rt.w === 256 && rt.data.equals(fake.data), 'PNG: запись → чтение без потерь');
const jar = U.writeZip([{ name: 'assets/minecraft/textures/gui/widgets.png', data: PNG.encode(fake) }, { name: 'x.class', data: Buffer.from('x') }]);
const wb = P.legacyWidgets(jar), wi = PNG.decode(wb), px = (im, x, y) => [...im.data.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 4)].join();
ok(wi && px(wi, 5, 10) === px(fake, 5, 10) && px(wi, 200, 66) === px(fake, 200, 66) && px(wi, 0, 120) === px(fake, 0, 120) && px(wi, 100, 45) === px(fake, 100, 45) && px(wi, 100, 106) === px(fake, 100, 106), 'вне кнопок пиксели не тронуты (панель предметов цела)');
const btn0 = PNG.decode(fs.readFileSync(path.join(__dirname, '..', 'src/main/assets/voxpack/button_highlighted.png'))), btn = { w: 200, h: 20, data: btn0.data.subarray(0, 200 * 20 * 4) };
const pb = (x, y) => [...btn.data.subarray((y * 200 + x) * 4, (y * 200 + x) * 4 + 4)].join();
ok(px(wi, 0, 86) === pb(0, 0) && px(wi, 199, 105) === pb(199, 19) && px(wi, 50, 90) === pb(50, 4) && px(wi, 0, 86) !== px(fake, 0, 86), 'три кнопки заменены (наведённая в y=86)');
ok(P.legacyWidgets(null) === null && P.legacyWidgets(Buffer.from('nope')) === null && P.legacyWidgets(U.writeZip([{ name: 'a', data: Buffer.from('1') }])) === null, 'нет клиента / нет widgets.png — пропускаем');
const small = U.writeZip([{ name: 'assets/minecraft/textures/gui/widgets.png', data: PNG.encode({ w: 512, h: 512, data: Buffer.alloc(512 * 512 * 4) }) }]); ok(P.legacyWidgets(small) === null, 'нестандартный размер — не трогаем');
const e2 = entries(P.build('1.20.1', jar)); ok(Object.keys(e2).includes('assets/minecraft/textures/gui/widgets.png') && !Object.keys(entries(P.build('1.21.4', jar))).includes('assets/minecraft/textures/gui/widgets.png'), 'widgets.png только для версий до 1.20.2');
ok(Object.keys(entries(P.build('1.20.1'))).length === 3, 'без клиента пак для старых версий остаётся рабочим (логотип)');
const gj = fs.mkdtempSync(path.join(os.tmpdir(), 'vox-jar-')), jp = path.join(gj, 'c.jar'); fs.writeFileSync(jp, jar); const gd = path.join(gj, 'g'); fs.mkdirSync(gd);
ok(P.apply(gd, '1.19.2', 'vanilla', true, jp) && Object.keys(entries(fs.readFileSync(path.join(gd, 'resourcepacks', P.NAME)))).includes('assets/minecraft/textures/gui/widgets.png'), 'apply с клиентом кладёт пак с кнопками');
console.log('voxpack: ok (' + n + ')');
