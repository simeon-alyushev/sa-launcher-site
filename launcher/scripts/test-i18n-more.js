// Дополнительные переводы: полнота, плейсхолдеры, уже существующие переводы не затираются.   node scripts/test-i18n-more.js
const assert = require('assert'), { KEYS, LANGS: L0 } = require('../src/renderer/i18n.js');
const orig = {}; for (const c in L0) orig[c] = { ...L0[c].t };              // до подмешивания
const { MORE } = require('../src/renderer/i18n-more.js'), L = L0, en = L.en.t;
const extra = Object.keys(en).filter(k => !KEYS.includes(k)), ph = s => (String(s).match(/\{[^}]*\}|%[sd]/g) || []).sort().join();
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
for (const c of ['uk', 'pl', 'de', 'fr', 'es']) {
  ok(Object.keys(MORE[c]).length === extra.length && extra.every(k => k in MORE[c]), c + ': все ' + extra.length + ' строк переведены');
  const same = extra.filter(k => L[c].t[k] === en[k]).length; ok(same <= 30, c + ': осталось на английском ' + same + ' (имена и технические слова)');
  ok(extra.every(k => ph(L[c].t[k]) === ph(en[k])), c + ': плейсхолдеры {0} сохранены');
  ok(extra.every(k => typeof L[c].t[k] === 'string' && L[c].t[k].trim()), c + ': нет пустых');
  const had = extra.filter(k => orig[c][k] !== undefined && orig[c][k] !== en[k]); ok(had.every(k => L[c].t[k] === orig[c][k]), c + ': ' + had.length + ' прежних переводов не затёрто');
}
ok(extra.every(k => L.ru.t[k] === orig.ru[k]) && KEYS.every(k => L.pl.t[k] === orig.pl[k]), 'ru и базовые ключи не тронуты');
ok(!MORE.pt && L.pt.t.wxEv === en.wxEv, 'остальные языки пока без изменений (следующие порции)');
console.log('i18n-more: ok (' + n + ')');
