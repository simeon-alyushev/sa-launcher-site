// Vox Community (интерфейс) в настоящем Chromium на preview.html?backend=1.   node scripts/test-community-ui.js
const assert = require('assert'), path = require('path');
let pw; try { pw = require('playwright'); } catch (_) { console.log('community ui: пропущено (нет Playwright)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }), errs = [];
  page.emulateMedia({ reducedMotion: 'reduce' }); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html') + '?backend=1'); await page.waitForTimeout(900);
  await page.evaluate(() => { S.settings.lang = 'ru'; }); await page.click('[data-go="community"]'); await page.waitForTimeout(400);
  assert((await page.textContent('#view')).includes('Лёгкая сборка'), 'каталог показывает сборки');
  assert.strictEqual(await page.locator('[data-cmopen]').count(), 2);
  await page.fill('#cmq', 'ещё'); await page.press('#cmq', 'Enter'); await page.waitForTimeout(300); assert.strictEqual(await page.locator('[data-cmopen]').count(), 1, 'поиск работает');
  await page.fill('#cmq', ''); await page.press('#cmq', 'Enter'); await page.waitForTimeout(300);
  // открыть и установить
  await page.click('[data-cmopen="aaaaaaaaaaaa"]'); await page.waitForTimeout(300); assert((await page.textContent('#modal')).includes('Sodium'));
  await page.click('[data-cminst]'); await page.waitForTimeout(400); assert((await page.textContent('#modal')).includes('Будет установлено: 3'), 'показан план');
  await page.click('[data-cmgo]'); await page.waitForTimeout(600);
  assert(await page.evaluate(() => __cm.calls.some(c => c[0] === 'communityDownload')), 'счётчик установок вызван'); assert.strictEqual(await page.evaluate(() => S.view), 'library', 'после установки — библиотека');
  // жалоба
  await page.click('[data-go="community"]'); await page.waitForTimeout(300); await page.click('[data-cmopen="aaaaaaaaaaaa"]'); await page.waitForTimeout(300);
  await page.click('[data-cmrp]'); await page.selectOption('#cmrr', 'spam'); await page.click('[data-cmrsend]'); await page.waitForTimeout(300);
  assert(await page.evaluate(() => __cm.calls.some(c => c[0] === 'communityReport' && c[1].reason === 'spam')), 'жалоба ушла');
  // публикация
  await page.click('[data-cmpub]'); await page.waitForTimeout(300); assert((await page.textContent('#modal')).includes('3 элементов'), 'экспорт показал состав');
  await page.click('[data-cmpsend]'); await page.waitForTimeout(500);
  assert(await page.evaluate(() => __cm.calls.some(c => c[0] === 'communityPublish' && c[1].items.length === 3 && c[1].loader === 'fabric')), 'публикация отправлена'); assert((await page.textContent('#view')).includes('Моя сборка'), 'видна во вкладке «Мои сборки»');
  // модерация владельца
  await page.click('[data-cmtab="queue"]'); await page.waitForTimeout(300); assert((await page.textContent('#view')).includes('2 жалоб'));
  await page.click('[data-cmappr]'); await page.waitForTimeout(400); assert((await page.textContent('#view')).includes('Очередь пуста'), 'после одобрения очередь пуста');
  // не владелец вкладку модерации не видит
  await page.evaluate(() => { S.backend.owner = false; SACommunity.draw(); }); assert.strictEqual(await page.locator('[data-cmtab="queue"]').count(), 0);
  assert.deepStrictEqual(errs, [], 'ошибок страницы нет: ' + errs.join('; ')); await b.close(); console.log('community ui: ok');
})().catch(e => { console.error(e); process.exit(1); });
