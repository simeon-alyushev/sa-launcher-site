// «Что нового» после обновления: один раз на версию, разбор заметок релиза, окно в интерфейсе.   node scripts/test-whatsnew.js
const assert = require('assert'), path = require('path'), { decide, parseNotes } = require('../src/main/core/whatsnew');
// когда показывать
assert.deepStrictEqual(decide({ last: '2.5.4', current: '2.5.5', fresh: false }), { show: true, remember: '2.5.5' }, 'обновление — показать');
assert.deepStrictEqual(decide({ last: '2.5.5', current: '2.5.5', fresh: false }), { show: false, remember: null }, 'та же версия — не показывать');
assert.deepStrictEqual(decide({ last: undefined, current: '2.5.5', fresh: true }), { show: false, remember: '2.5.5' }, 'первая установка — не показывать, но запомнить');
assert.deepStrictEqual(decide({ last: undefined, current: '2.5.5', fresh: false }), { show: false, remember: '2.5.5' }, 'старый пользователь без записи — запомнить без окна');
assert.deepStrictEqual(decide({ last: '2.6.0', current: '2.5.5', fresh: false }), { show: false, remember: '2.5.5' }, 'откат на старую версию — без окна');
assert.strictEqual(decide({ last: '2.5.9', current: '2.5.10', fresh: false }).show, true, '2.5.10 новее 2.5.9');
// заметки релиза GitHub
const body = `## What's Changed
* Проверка запуском + скины Mojang/Ely.by (CustomSkinLoader) by @simeon-alyushev in https://github.com/simeon-alyushev/sa-launcher-site/pull/9
* Лаунчер почти не ест память, пока идёт игра by @simeon-alyushev in https://github.com/simeon-alyushev/sa-launcher-site/pull/10
* Скин хоста в LAN: **CustomSkinLoader** по умолчанию выключен by @simeon-alyushev in https://github.com/x/y/pull/11
- Своя строка без автора

## New Contributors
* @someone made their first contribution in https://github.com/x/y/pull/20

**Full Changelog**: https://github.com/x/y/compare/v2.5.3...v2.5.4`;
const n = parseNotes(body);
assert.strictEqual(n.length, 4, JSON.stringify(n)); assert.strictEqual(n[0].text, 'Проверка запуском + скины Mojang/Ely.by (CustomSkinLoader)'); assert.strictEqual(n[0].pr, 9);
assert(n[2].text === 'Скин хоста в LAN: CustomSkinLoader по умолчанию выключен', n[2].text); assert.strictEqual(n[3].pr, null);
assert.deepStrictEqual(parseNotes(''), []); assert.deepStrictEqual(parseNotes('Просто текст без списка'), []);
assert.strictEqual(parseNotes(Array.from({ length: 40 }, (_, i) => '* пункт ' + i).join('\n')).length, 15, 'не больше 15 пунктов');
// окно в интерфейсе
let pw; try { pw = require('playwright'); } catch (_) { console.log('OK whatsnew (без UI: нет Playwright)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html') + '?whatsnew=1'); await page.waitForTimeout(1500);
  const txt = await page.textContent('#modal'); assert(/2\.5\.6/.test(txt) && /Проверка запуском/.test(txt) && /Поле мыши/.test(txt), 'окно со списком: ' + txt.slice(0, 120));
  assert.strictEqual(await page.locator('#modal li').count(), 3);
  await page.click('#modal [data-close]'); await page.waitForTimeout(400); assert(!(await page.textContent('#modal')).includes('2.5.6'), 'закрывается');
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html')); await page.waitForTimeout(1200);
  assert(!(await page.textContent('#modal')).includes('обновлён'), 'без обновления окна нет');
  assert(!errs.length, errs.join('; ')); await b.close(); console.log('OK whatsnew');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
