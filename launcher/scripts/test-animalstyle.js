// Переключатель «Стиль животных»: новый (SAPane) ⇄ старый пиксельный (SAPaneOld). Нужен Playwright — иначе проверки пропускаются.
const path = require('path'), assert = require('assert');
let pw; try { pw = require('playwright'); } catch (_) { console.log('  ⚠ Playwright не найден: проверки пропущены'); console.log('animalstyle: ok (частично)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html')); await page.waitForTimeout(900);
  const wait = ms => page.waitForTimeout(ms);
  const st = () => page.evaluate(() => ({ style: SAWeather.debug().paneStyle, nw: SAPane.debug().run, old: SAPaneOld.debug().run, cvNew: !!document.getElementById('wx-pane'), cvOld: !!document.getElementById('wx-pane-old') }));
  const theme = async (t, style) => { await page.evaluate(([t2, s2]) => { S.settings.theme = t2; S.settings.anims = true; S.settings.animalStyle = s2; applyTheme({ instant: true }); }, [t, style]); await wait(900); };
  for (const th of ['warm', 'autumn', 'spring', 'cold', 'night']) {
    await theme(th, 'new'); let s = await st(); assert.strictEqual(s.style, 'new'); assert(s.nw && !s.old, th + ': новый стиль должен работать один: ' + JSON.stringify(s));
    await page.evaluate(() => { S.settings.animalStyle = 'old'; applyTheme(); }); await wait(900); s = await st();
    assert.strictEqual(s.style, 'old'); if (th !== 'night' || true) assert(s.old && !s.nw, th + ': после переключения должен работать старый: ' + JSON.stringify(s));
    await page.evaluate(() => { S.settings.animalStyle = 'new'; applyTheme(); }); await wait(900); s = await st();
    assert(s.nw && !s.old, th + ': обратно на новый: ' + JSON.stringify(s));
    console.log('  ✓ ' + th + ': new → old → new');
  }
  // третий стиль «реалистичный»: те же звери (SAPane), но с фактурой; переключение туда-обратно и по темам
  for (const th of ['warm', 'autumn', 'spring', 'night']) {
    await theme(th, 'real'); let r = await st(); assert.strictEqual(r.style, 'real'); assert(r.nw && !r.old, th + ': реалистичный работает на SAPane: ' + JSON.stringify(r));
    assert(await page.evaluate(() => SAArt.real === true), 'режим фактуры включён');
    await page.evaluate(() => { SAPane._t.clear(); const t = { warm: 'crab', autumn: 'squirrel', spring: 'frog', night: 'cat' }[S.settings.theme]; SAPane._t.add(t, { at: .5, set: { st: 'idle', tm: 30 } }); }); await wait(500);
    const px = await page.evaluate(() => { const c = document.getElementById('wx-pane'), x = c.getContext('2d'), e = SAPane._t.ents()[0], d = c.width / innerWidth, im = x.getImageData(Math.round((e.x - 40) * d), Math.round((e.y - 60) * d), Math.round(80 * d), Math.round(64 * d)).data; let n = 0; for (let i = 3; i < im.length; i += 4) if (im[i] > 40) n++; return n; });
    assert(px > 200, th + ': зверь реально нарисован в реалистичном стиле (' + px + ' пикс.)');
    await page.evaluate(() => { S.settings.animalStyle = 'new'; applyTheme(); }); await wait(700); assert.strictEqual(await page.evaluate(() => SAArt.real), false, 'после возврата на новый фактура выключена');
    console.log('  ✓ ' + th + ': реалистичный стиль рисует зверя и выключается');
  }
  // старый стиль с нуля (после перезапуска с сохранённой настройкой)
  await theme('warm', 'old'); const s = await st(); assert(s.old && !s.nw, JSON.stringify(s));
  await page.evaluate(() => { S.settings.theme = 'dark'; applyTheme({ instant: true }); }); await wait(900);
  const e = await st(); assert(!e.old && !e.nw, 'после ухода с темы оба выключены: ' + JSON.stringify(e));
  assert.deepStrictEqual(errs, [], 'ошибки консоли: ' + errs.join(' | '));
  console.log('  ✓ старый стиль сразу после запуска; выключение тем'); await b.close(); console.log('animalstyle: ok');
})().catch(e => { console.error(e); process.exit(1); });
