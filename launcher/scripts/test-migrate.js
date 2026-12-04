// Переезд со старого названия: данные не теряются, ничего не затирается, повтор безопасен.   node scripts/test-migrate.js
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const M = require('../src/main/core/migrate'), Boost = require('../src/main/core/boost');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vox-mig-')), w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; };

// 1) старая папка переезжает целиком, новая пустая (Electron мог успеть создать в ней кэш)
const old = path.join(root, M.LEGACY_DIR), neu = path.join(root, 'Voxlin');
w(path.join(old, 'settings.json'), '{"settings":{"lang":"ru"}}'); w(path.join(old, 'instances', 'a', 'instance.json'), JSON.stringify({ id: 'a', name: 'Vanilla SA' }));
w(path.join(old, 'instances', 'b', 'instance.json'), JSON.stringify({ id: 'b', name: 'Мой Vanilla SA' })); w(path.join(old, 'instances', 'a', '.minecraft', 'saves', 'World', 'level.dat'), 'dat');
w(path.join(neu, 'Cache', 'x'), 'junk');
let r = M.migrateDataDir(root, neu);
ok(r.moved === 2 && r.left === 0, 'переехали settings.json и instances: ' + JSON.stringify(r));
ok(fs.readFileSync(path.join(neu, 'settings.json'), 'utf8').includes('"ru"'), 'настройки на месте');
ok(fs.existsSync(path.join(neu, 'instances', 'a', '.minecraft', 'saves', 'World', 'level.dat')), 'миры на месте');
ok(fs.existsSync(path.join(neu, 'Cache', 'x')), 'чужое в новой папке цело');
ok(!fs.existsSync(old), 'пустая старая папка убрана');

// 2) повтор ничего не ломает
r = M.migrateDataDir(root, neu); ok(r.moved === 0 && r.skipped === 0, 'повторный запуск — пусто');

// 3) в новой папке уже есть свои настройки — их не затираем, старые остаются нетронутыми
w(path.join(old, 'settings.json'), 'OLD'); w(path.join(old, 'extra.txt'), 'E'); w(path.join(neu, 'settings.json'), 'NEW');
r = M.migrateDataDir(root, neu);
ok(fs.readFileSync(path.join(neu, 'settings.json'), 'utf8') === 'NEW', 'новые настройки не затёрты'); ok(fs.existsSync(path.join(neu, 'extra.txt')), 'недостающее доехало');
ok(r.skipped === 1 && fs.existsSync(path.join(old, 'settings.json')), 'конфликтный файл остался в старой папке, ничего не потеряно');

// 4) нет старой папки / то же место
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'vox-mig2-')); ok(M.migrateDataDir(empty, path.join(empty, 'nope')).moved === 0 && !fs.existsSync(path.join(empty, 'nope')), 'нет старой папки — тихо, ничего не создаём'); fs.rmSync(empty, { recursive: true, force: true }); ok(M.migrateDataDir(root, old).moved === 0, 'тот же путь — ничего');

// 5) имена готовых сборок обновляются, пользовательские — нет
ok(M.renameLegacyInstances(path.join(neu, 'instances')) === 1, 'переименована одна сборка');
ok(JSON.parse(fs.readFileSync(path.join(neu, 'instances', 'a', 'instance.json'), 'utf8')).name === 'Vox Vanilla', 'Vanilla SA → Vox Vanilla');
ok(JSON.parse(fs.readFileSync(path.join(neu, 'instances', 'b', 'instance.json'), 'utf8')).name === 'Мой Vanilla SA', 'пользовательское имя цело');
ok(M.renameLegacyInstances(path.join(root, 'none')) === 0, 'нет папки сборок — 0');

// 6) откат Vox Boost работает и для копии, сделанной до переименования; новая копия поверх старой не создаётся
const g = path.join(root, 'game'); w(path.join(g, 'options.txt'), 'renderDistance:32\nfancyGraphics:true\n'); w(path.join(g, 'options.txt.sa-boost.bak'), 'renderDistance:12\n');
ok(Boost.preview(g, 'fps').backup === true, 'старая копия видна как резервная');
Boost.applyOptions(g, 'fps'); ok(!fs.existsSync(path.join(g, Boost.BAK)), 'исходник не перезаписан новой копией');
Boost.revertOptions(g); ok(fs.readFileSync(path.join(g, 'options.txt'), 'utf8') === 'renderDistance:12\n', 'откат вернул оригинал из старой копии');
fs.rmSync(root, { recursive: true, force: true });
console.log('миграция: ' + pass + ' проверок ✔');
