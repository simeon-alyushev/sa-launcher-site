// Недавние миры и серверы: внизу главной (а не мелкими значками в боковой панели).   node scripts/test-recent-ui.js
const assert = require('assert'), path = require('path');
let pw; try { pw = require('playwright'); } catch (_) { console.log('recent ui: пропущено (нет Playwright)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }), errs = [];
  page.emulateMedia({ reducedMotion: 'reduce' }); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html') + '?recent=1'); await page.waitForTimeout(1200);
  await page.evaluate(() => { S.settings.lang = 'ru'; renderView(); }); await page.waitForTimeout(300);
  assert.strictEqual(await page.locator('#rail .rq, #rail [data-qw], #rail [data-qs]').count(), 0, 'в боковой панели значков миров и серверов больше нет');
  const order = await page.evaluate(() => [...document.querySelectorAll('#view h2')].map(h => h.textContent.trim())); assert(order.length === 3 && /Недавние миры и серверы/.test(order[1]) && /Популярные/.test(order[2]), 'порядок блоков: ' + order.join(' | '));
  assert.strictEqual(await page.locator('#recq .qc').count(), 3, 'два мира и один сервер'); assert((await page.textContent('#recq')).includes('play.example.net'));
  assert.strictEqual(await page.locator('#recq [data-qw]').count(), 2); assert.strictEqual(await page.locator('#recq [data-qs]').count(), 1);
  // запуск по кнопке: вызывается inst:play с нужным миром
  await page.evaluate(() => { window.__calls = []; const o = sa.call; sa.call = (n, a) => { if (n === 'inst:play') window.__calls.push(a); return o(n, a); }; });
  await page.click('#recq [data-qs]'); await page.waitForTimeout(300); const c = await page.evaluate(() => window.__calls); assert(c.length === 1 && c[0].quick.server === 'play.example.net', 'запуск сервера: ' + JSON.stringify(c));
  assert.deepStrictEqual(errs, [], 'ошибок нет: ' + errs.join('; ')); await b.close(); console.log('recent ui: ok');
})().catch(e => { console.error(e); process.exit(1); });
