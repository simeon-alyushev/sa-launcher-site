'use strict';
// Переезд со старого названия: данные игроков (настройки, сборки, миры) лежат в папке по имени приложения,
// а имя изменилось. Без переноса при обновлении всё выглядело бы пустым.
// Переносит поэлементно (rename — мгновенно, даже для гигабайтов), ничего не затирает и безопасно повторяется:
// если часть файлов была занята старым процессом, они доедут при следующем запуске.
const fs = require('fs'), path = require('path');

const LEGACY_DIR = 'SA Launcher';
// Имена, которые лаунчер сам давал готовым сборкам; пользовательские имена не трогаем.
const LEGACY_NAMES = { 'Vanilla SA': 'Vox Vanilla', 'PvP SA': 'Vox PvP', 'Servers SA': 'Vox Servers', 'Explorer SA': 'Vox Explorer', 'Lite SA': 'Vox Lite', 'Cinematic SA': 'Vox Cinematic' };

function moveEntry(from, to) {
  try { fs.renameSync(from, to); return true; }
  catch (e) {
    if (e.code !== 'EXDEV') return false;                              // занят/нет прав: попробуем в следующий раз
    try { fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false }); fs.rmSync(from, { recursive: true, force: true }); return true; } catch (_) { return false; }
  }
}

// appData — папка данных приложений ОС, dest — новая папка данных. Возвращает { moved, skipped, left }.
function migrateDataDir(appData, dest, legacy = LEGACY_DIR) {
  const src = path.join(appData, legacy), r = { moved: 0, skipped: 0, left: 0 };
  if (!fs.existsSync(src) || path.resolve(src) === path.resolve(dest)) return r;
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const to = path.join(dest, name);
    if (fs.existsSync(to)) { r.skipped++; continue; }                   // в новой папке уже есть своё — не затираем
    if (moveEntry(path.join(src, name), to)) r.moved++; else r.left++;
  }
  try { if (!r.left && !r.skipped) fs.rmdirSync(src); } catch (_) {}   // пустую старую папку убираем
  return r;
}

// Сборки, созданные из готовых наборов, носят старые названия — переименовываем только те, что совпали точно.
function renameLegacyInstances(instDir) {
  let n = 0;
  let ids = []; try { ids = fs.readdirSync(instDir); } catch (_) { return 0; }
  for (const id of ids) {
    const f = path.join(instDir, id, 'instance.json');
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (LEGACY_NAMES[j.name]) { j.name = LEGACY_NAMES[j.name]; fs.writeFileSync(f, JSON.stringify(j, null, 1)); n++; } } catch (_) {}
  }
  return n;
}

module.exports = { migrateDataDir, renameLegacyInstances, LEGACY_DIR, LEGACY_NAMES };
