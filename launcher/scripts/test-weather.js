// Погода и существа (векторный дизайн): ветер, события, звери и их поведение, реакция на курсор, производительность, режимы.   node scripts/test-weather.js
// Часть проверок идёт в настоящем Chromium (Playwright) на странице preview/preview.html; без Playwright эта часть пропускается с сообщением.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '../src/renderer/');

// ---- 1) ветер: чистая функция ----
{
  const ctx = { performance: { now: () => 5000 } }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(R + 'wind.js', 'utf8') + ';this.W=SAWind;', ctx); const W = ctx.W;
  let max = 0, sum = 0; for (let t = 0; t < 3000; t += .25) { const v = W.speed(t); assert(Number.isFinite(v)); max = Math.max(max, Math.abs(v)); sum += Math.abs(v); }
  assert(max <= W.MAX && max > 15, 'ветер ограничен и не нулевой: ' + max); assert(W.speed(10.5) === W.speed(10.5), 'детерминирован: слои дуют одинаково');
  W.setBoost(1); for (let i = 0; i < 100; i++) W.tick(i * .05 + 1, .05); assert(W.boost > .95, 'boost плавно растёт'); let s2 = 0; for (let t = 0; t < 3000; t += .25) s2 += Math.abs(W.speed(t)); assert(s2 > sum * 2, 'метель/гроза заметно усиливают ветер');
  assert(Math.abs(W.speed(1) - W.speed(1.04)) < 6, 'порывы плавные (нет скачков)');
  W.reset(); assert.strictEqual(W.boost, 0); W.setBoost(5); assert(W.boost === 0 && true); W.tick(9, .1); assert(W.boost <= 1);
  // нет доступа к DOM
  assert(!/document|window/.test(fs.readFileSync(R + 'wind.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')));
  console.log('  ✓ ветер');
}
// ---- 2) статические проверки: нет пикселей, нет внешних картинок ----
{
  const art = fs.readFileSync(R + 'art.js', 'utf8'), pane = fs.readFileSync(R + 'pane.js', 'utf8'), fx = fs.readFileSync(R + 'fx.js', 'utf8');
  assert(!fs.existsSync(R + 'pixels.js'), 'пиксельные спрайты удалены');
  for (const [n, t] of [['pane', pane], ['fx', fx], ['art', art]]) { assert(!/imageSmoothingEnabled = false/.test(t), n + ': сглаживание включено'); assert(!/PX\./.test(t), n + ': нет PX'); }
  assert(!/https?:\/\/(?!www\.w3\.org)/.test(art), 'art.js без внешних ссылок'); assert(!/new Image|\.png|\.jpe?g/i.test(art), 'art.js: ничего не загружает');
  assert(/pointer-events:none/.test(fs.readFileSync(R + 'weather.css', 'utf8')), 'слой погоды не перехватывает мышь');
  console.log('  ✓ без пикселей и внешних файлов');
}
let pw; try { pw = require('playwright'); } catch (_) { console.log('  ⚠ Playwright не найден: браузерные проверки пропущены'); console.log('weather: ok (частично)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html')); await page.waitForTimeout(900);
  const theme = async (t, w = 700) => { await page.evaluate(t2 => { S.settings.theme = t2; S.settings.anims = true; applyTheme({ instant: true }); }, t); await page.waitForTimeout(w); };
  const dbg = () => page.evaluate(() => SAPane.debug()), ents = () => page.evaluate(() => SAPane._t.ents());
  const wait = ms => page.waitForTimeout(ms);

  // 3) все темы: работают без ошибок, осадки есть, лимиты соблюдены
  for (const t of ['cold', 'spring', 'autumn', 'warm', 'night']) { await theme(t, 1500); const d = await dbg(); assert(d.run && d.theme === t, t + ' запущена'); assert(d.parts <= 260 + 60, t + ': частиц в пределах'); if (t !== 'night') assert(d.parts > 5, t + ': осадки идут'); }
  console.log('  ✓ темы запускаются');
  // 4) слой не мешает интерфейсу: не перехватывает мышь, кнопки работают
  await theme('autumn', 800);
  const pe = await page.evaluate(() => getComputedStyle(document.getElementById('wx-pane')).pointerEvents); assert.strictEqual(pe, 'none');
  const hit = await page.evaluate(() => { let bad = 0; for (let x = 100; x < 1100; x += 97) for (let y = 60; y < 760; y += 83) { const el = document.elementFromPoint(x, y); if (el && (el.id === 'wx-pane' || el.id === 'wx-acc' || el.id === 'fx')) bad++; } return bad; }); assert.strictEqual(hit, 0, 'ни одна точка не перехвачена холстом погоды');
  await page.evaluate(() => go('library')); await wait(200); assert.strictEqual(await page.evaluate(() => S.view), 'library', 'интерфейс отзывается');
  await page.evaluate(() => go('home')); await wait(700);
  console.log('  ✓ мышь и клики не блокируются');
  // 5) белка грызёт орех: подходит, орех исчезает, орех уменьшается, затем снова ходит
  await page.evaluate(() => SAPane._t.clear());
  const sq = await page.evaluate(() => SAPane._t.add('squirrel', { at: .3, set: { face: 1 } })); await page.evaluate(() => SAPane._t.add('acorn', { at: .36 }));
  const seen = new Set(); let minNut = 1, ateAt = 0; for (let i = 0; i < 90; i++) { await wait(150); const es = await ents(), q = es.find(e => e.type === 'squirrel'); if (!q) break; seen.add(q.st); if (q.st === 'eat') { ateAt = ateAt || i; minNut = Math.min(minNut, q.nut); } if (seen.has('eat') && q.st !== 'eat') break; }
  assert(seen.has('eat'), 'белка начала есть орех: ' + [...seen]); assert(minNut < .8, 'орех постепенно съедается: ' + minNut); assert(!(await ents()).some(e => e.type === 'acorn' && !e.dead), 'орех съеден'); 
  console.log('  ✓ белка находит и грызёт орех (' + [...seen].join('→') + ')');
  // 6) реакция на курсор: лягушка (spring) отпрыгивает, краб убегает, белка убегает, кот просыпается и смотрит
  await theme('spring', 600); await page.evaluate(() => SAPane._t.clear());
  let f = await page.evaluate(() => SAPane._t.add('frog', { at: .5 })); await wait(300); const f0 = (await ents()).find(e => e.type === 'frog');
  for (let i = 0; i < 8; i++) { await page.mouse.move(f.x + 45 - i * 2, f.y - 6 + i); await wait(50); }
  await wait(900); const f1 = (await ents()).find(e => e.type === 'frog'); assert(Math.abs(f1.x - f0.x) > 12 || f1.st === 'air', 'лягушка отпрыгнула от курсора: ' + f0.x + ' → ' + f1.x); assert(f1.x < f0.x + 3, 'в сторону от курсора');
  await theme('warm', 600); await page.evaluate(() => SAPane._t.clear()); let c = await page.evaluate(() => SAPane._t.add('crab', { at: .5, set: { st: 'idle', tm: 9 } })); const c0 = (await ents()).find(e => e.type === 'crab').x;
  for (let i = 0; i < 10; i++) { await page.mouse.move(c.x + 50 - i * 2, c.y - 8); await wait(50); } await wait(800); const c1 = (await ents()).find(e => e.type === 'crab'); assert(c1.x < c0 - 8, 'краб убегает от курсора: ' + c0 + ' → ' + c1.x);
  await theme('night', 600); await page.evaluate(() => SAPane._t.clear()); let k = await page.evaluate(() => SAPane._t.add('cat', { at: .5, set: { st: 'sleep', tm: 60 } })); await wait(200); assert.strictEqual((await ents()).find(e => e.type === 'cat').st, 'sleep');
  await page.mouse.move(k.x + 160, k.y - 10); await wait(300); assert.strictEqual((await ents()).find(e => e.type === 'cat').st, 'sleep', 'далёкий курсор кота не будит');
  for (let i = 0; i < 40; i++) { await page.mouse.move(k.x + 40 + (i % 2) * 8, k.y - 12); await wait(60); } const cs = (await ents()).find(e => e.type === 'cat').st; assert(cs !== 'sleep', 'кот проснулся, когда курсор рядом: ' + cs);
  console.log('  ✓ звери реагируют на курсор (лягушка, краб, кот)');
  // 7) события погоды: метель и гроза плавно усиливают ветер; молния одиночная, короткая
  await theme('cold', 600); const base = (await dbg()).parts; await page.evaluate(() => SAPane._t.event()); await wait(3500); const dc = await dbg(); assert(dc.event && dc.boost > .5, 'метель началась, ветер усилился: ' + dc.boost); assert(dc.parts > base * 1.05 || dc.parts >= 100, 'снега стало больше');
  await theme('spring', 600); await page.evaluate(() => SAPane._t.event()); let flashes = 0, prev = false, maxLen = 0, st = 0; for (let i = 0; i < 70; i++) { await wait(100); const d = await dbg(); if (d.flash && !prev) { flashes++; st = i; } if (!d.flash && prev) maxLen = Math.max(maxLen, i - st); prev = d.flash; }
  assert(flashes >= 1 && flashes <= 2, 'молния есть, но редкая: ' + flashes); assert(maxLen <= 10, 'вспышка короче секунды: ' + maxLen * .1);
  await theme('night', 900); const dn = await dbg(); assert(dn.boost < .2 || !dn.event, 'смена темы гасит событие'); 
  console.log('  ✓ метель и гроза');
  // 8) производительность: кадры при полной нагрузке (headless без GPU — запас ×)
  await theme('cold', 400); await page.evaluate(() => { SAWeather.setMax(20); }); await wait(1500);
  const perf = await page.evaluate(() => new Promise(res => { const ts = []; let n = 0; const f = t => { ts.push(t); if (++n < 150) requestAnimationFrame(f); else { const d = ts.slice(1).map((v, i) => v - ts[i]).sort((a, b) => a - b); res({ avg: d.reduce((a, b) => a + b, 0) / d.length, p95: d[Math.floor(d.length * .95)] }); } }; requestAnimationFrame(f); }));
  assert(perf.avg < 40 && perf.p95 < 90, 'кадры в норме: ' + JSON.stringify(perf)); console.log('  ✓ производительность: среднее ' + perf.avg.toFixed(1) + ' мс/кадр, p95 ' + perf.p95.toFixed(1));
  // 9) остановка: переход на обычную тему очищает всё
  await page.evaluate(() => { S.settings.theme = 'dark'; applyTheme({}); }); await wait(2200); const ds = await dbg(); assert(!ds.run && ds.parts === 0 && ds.ents === 0, 'всё убрано: ' + JSON.stringify(ds)); assert.strictEqual(await page.evaluate(() => SAWind.boost), 0, 'ветер сброшен');
  // 10) «Экономия ресурсов»: при reduce-motion нет частиц и зверей
  await page.emulateMedia({ reducedMotion: 'reduce' }); await theme('autumn', 900); const dr = await dbg(); assert(!dr.run && dr.parts === 0, 'при reduce-motion анимации нет: ' + JSON.stringify(dr));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // 11) настройка «нет анимаций»
  await page.evaluate(() => { S.settings.theme = 'cold'; S.settings.anims = false; applyTheme({ instant: true }); }); await wait(500); assert(!(await dbg()).run, 'при anims=false ничего не идёт');
  assert.deepStrictEqual(errs, [], 'ошибок страницы нет: ' + errs.join('; '));
  await b.close(); console.log('weather: ok');
})().catch(e => { console.error(e); process.exit(1); });
