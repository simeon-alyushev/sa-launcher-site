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
  // pixels.js теперь нужен только старому стилю животных (pane-old.js); новые модули (ниже) пиксельных спрайтов не используют
  { const old = fs.readFileSync(R + 'pane-old.js', 'utf8'); assert(/PX\./.test(old) && /SAPaneOld/.test(old), 'pane-old.js — старый пиксельный стиль'); }
  for (const [n, t] of [['pane', pane], ['fx', fx], ['art', art]]) { assert(!/imageSmoothingEnabled = false/.test(t), n + ': сглаживание включено'); assert(!/PX\./.test(t), n + ': нет PX'); }
  assert(!/https?:\/\/(?!www\.w3\.org)/.test(art), 'art.js без внешних ссылок'); assert(!/new Image|\.png|\.jpe?g/i.test(art), 'art.js: ничего не загружает');
  assert(/pointer-events:none/.test(fs.readFileSync(R + 'weather.css', 'utf8')), 'слой погоды не перехватывает мышь');
  console.log('  ✓ без пикселей и внешних файлов');
}

// ---- 2b) физика курсора: чистый модуль SAField ----
{
  const ctx = { performance: { now: () => 0 } }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(R + 'field.js', 'utf8') + ';this.F=SAField;', ctx); const F = ctx.F;
  const sweep = (speed, y = 0) => { F.leave(); let t = 0; for (let i = 0; i < 20; i++) { F.move(100 + i * speed * .016, y, t); t += 16; F.tick(t); } };
  const hit = (x, y, gain = 1) => { const p = { x, y }; let g = 0; for (let i = 0; i < 20; i++) g = Math.max(g, ctx.F.push(p, .016, gain, 1.6, 0)); return Math.hypot(p.ix || 0, p.iy || 0); };
  F.leave(); const idle = { x: 100, y: 0 }; F.push(idle, .016); assert(!idle.ix && !idle.iy, 'без движения мыши импульса нет');
  sweep(120); const slow = hit(F.S.x + 20, 25); sweep(1500); const fast = hit(F.S.x + 20, 25); assert(fast > slow * 1.5, 'быстрее мышь — сильнее импульс: ' + slow + ' / ' + fast);
  sweep(1500); const near = hit(F.S.x + 10, 10), far = hit(F.S.x + 150, 10); assert(near > far * 3, 'чем дальше от курсора, тем слабее: ' + near + ' / ' + far);
  sweep(9000); assert(hit(F.S.x + 5, 5) <= 1400, 'импульс ограничен — окно не взрывается');
  { sweep(1500); const dr = { x: F.S.x + 25, y: 20 }, x0 = dr.x, y0 = dr.y; for (let i = 0; i < 60; i++) { F.push(dr, .016, 2.8, 1.6); } const mv = Math.hypot(dr.x - x0, dr.y - y0); assert(mv > 90, 'капли дождя тоже разлетаются от резкого движения мыши: сдвиг ' + Math.round(mv) + ' px'); }
  sweep(1500); const p = { x: F.S.x + 15, y: 15 }; for (let i = 0; i < 5; i++) F.push(p, .016, 1, 1.6); const v0 = Math.hypot(p.ix, p.iy); F.leave();
  for (let i = 0; i < 150; i++) F.push(p, .016, 1, 1.6); assert(v0 > 20 && Math.hypot(p.ix || 0, p.iy || 0) < v0 * .1, 'импульс сохраняется и затухает: ' + v0 + ' → ' + Math.hypot(p.ix || 0, p.iy || 0));
  F.leave(); F.move(0, 0, 0); F.move(300, 0, 16); F.tick(16); assert(F.S.act); F.tick(1500); assert(!F.S.act, 'поток гаснет, когда мышь остановилась');
  const a = {x:0,y:0}; for (let i = 0; i < 30; i++) a.x += 3, F.push(a, .016, 1, 1.6); assert(a.x === 90, 'вне активного потока частицы не трогаются');
  const art = fs.readFileSync(R + 'art.js', 'utf8'); const nop = () => new Proxy(function () {}, { get: (t, k) => k === 'addColorStop' ? () => {} : nop(), apply: () => nop() }), c2 = { window: { devicePixelRatio: 1 }, document: { createElement: () => ({ width: 0, height: 0, getContext: () => nop() }) } }; vm.createContext(c2); vm.runInContext(art + ';this.A=SAArt;', c2);
  const A = c2.A; for (const f of ['crabRate', 'catRate', 'gait']) assert(typeof A[f] === 'function', 'SAArt.' + f);
  assert(Math.abs(A.crabRate() - A.CRAB_G.duty * Math.PI / A.CRAB_G.A) < 1e-9 && A.catRate(false) > 0 && A.catRate(true) > 0, 'фаза шага = v·duty·π/A: опорная лапа едет со скоростью тела (нет скольжения)');
  console.log('  ✓ физика курсора (SAField) и темп походки');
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
  const sq = await page.evaluate(() => SAPane._t.add('squirrel', { at: .3, set: { face: 1, jt: 1e9 } })); await page.evaluate(() => SAPane._t.add('acorn', { at: .36 }));
  const seen = new Set(); let minNut = 1, ateAt = 0; for (let i = 0; i < 200; i++) { await wait(150); const es = await ents(), q = es.find(e => e.type === 'squirrel'); if (!q) break; seen.add(q.st); if (q.st === 'eat') { ateAt = ateAt || i; minNut = Math.min(minNut, q.nut); } if (seen.has('eat') && q.st !== 'eat') break; }
  assert(seen.has('eat'), 'белка начала есть орех: ' + [...seen]); assert(minNut < .8, 'орех постепенно съедается: ' + minNut); assert(!(await ents()).some(e => e.type === 'acorn' && !e.dead), 'орех съеден'); 
  console.log('  ✓ белка находит и грызёт орех (' + [...seen].join('→') + ')');
  // 6) реакция на курсор: лягушка (spring) отпрыгивает, краб убегает, белка убегает, кот просыпается и смотрит
  await theme('spring', 600); await page.evaluate(() => SAPane._t.clear());
  let f = await page.evaluate(() => SAPane._t.add('frog', { at: .5, set: { trust: false } })); await wait(300); const f0 = (await ents()).find(e => e.type === 'frog');
  let f1; for (let t = 0; t < 3; t++) {   // под нагрузкой кадры медленнее: даём до 3 попыток подойти курсором (лягушка прыгает с задержкой)
    for (let i = 0; i < 8; i++) { await page.mouse.move(f.x + 45 - i * 2, f.y - 6 + i); await wait(50); }
    await wait(900); f1 = (await ents()).find(e => e.type === 'frog'); if (f1.x < f0.x + 3 && (Math.abs(f1.x - f0.x) > 12 || f1.st === 'air')) break;
  }
  assert(Math.abs(f1.x - f0.x) > 12 || f1.st === 'air', 'лягушка отпрыгнула от курсора: ' + f0.x + ' → ' + f1.x); assert(f1.x < f0.x + 3, 'в сторону от курсора');
  await theme('warm', 600); await page.evaluate(() => SAPane._t.clear()); let c = await page.evaluate(() => SAPane._t.add('crab', { at: .5, set: { st: 'idle', tm: 9, trust: false } })); const c0 = (await ents()).find(e => e.type === 'crab').x;
  for (let i = 0; i < 10; i++) { await page.mouse.move(c.x + 50 - i * 2, c.y - 8); await wait(50); } await wait(800); const c1 = (await ents()).find(e => e.type === 'crab'); assert(c1.x < c0 - 8, 'краб убегает от курсора: ' + c0 + ' → ' + c1.x);
  await theme('night', 600); await page.evaluate(() => SAPane._t.clear()); let k = await page.evaluate(() => SAPane._t.add('cat', { at: .5, set: { st: 'sleep', tm: 60, trust: false } })); await wait(200); assert.strictEqual((await ents()).find(e => e.type === 'cat').st, 'sleep');
  await page.mouse.move(k.x + 160, k.y - 10); await wait(300); assert.strictEqual((await ents()).find(e => e.type === 'cat').st, 'sleep', 'далёкий курсор кота не будит');
  for (let i = 0; i < 40; i++) { await page.mouse.move(k.x + 40 + (i % 2) * 8, k.y - 12); await wait(60); } const cs = (await ents()).find(e => e.type === 'cat').st; assert(cs !== 'sleep', 'кот проснулся, когда курсор рядом: ' + cs);
  console.log('  ✓ звери реагируют на курсор (лягушка, краб, кот)');
  // 6b) поведение зверей: цикл прыжков и солнце
  {
    const seqOf = async (type, set, ms) => { await page.evaluate(([t, s]) => SAPane._t.add(t, { at: .5, set: s }), [type, set]); const seq = []; let last = ''; for (let t = 0; t < ms; t += 40) { await wait(40); const e = (await ents()).find(q => q.type === type); if (!e) break; if (e.st !== last) { seq.push(e.st); last = e.st; } } return seq.join(' '); };
    await theme('warm', 600); await page.evaluate(() => SAPane._t.clear());
    const sqs = await seqOf('squirrel', { st: 'walk', tm: 30, jt: .3 }, 5000); assert(/crouch air land walk/.test(sqs), 'белка прыгает: подготовка → полёт → приземление → ходьба: ' + sqs);
    await page.evaluate(() => SAPane._t.clear()); const cts = await seqOf('crab', {}, 6000); assert(!/air/.test(cts), 'крабы не получили новой анимации прыжка: ' + cts);
    await theme('spring', 600); await page.evaluate(() => SAPane._t.clear());
    const fs_ = await seqOf('frog', {}, 8000); assert(/idle crouch air land idle/.test(fs_), 'лягушка: покой → подготовка → прыжок → приземление → пауза: ' + fs_);
    assert(!/idle air|land crouch|crouch land|air crouch/.test(fs_), 'порядок состояний лягушки не нарушен (между прыжками всегда пауза): ' + fs_);
    await theme('warm', 700); await page.evaluate(() => SAPane._t.clear());
    const sun = await page.evaluate(() => { const c = document.getElementById('fx'), r = c.width / innerWidth, x = Math.round(innerWidth * .88 * r), y = Math.round(Math.min(innerHeight * .1, 30) * r), d = c.getContext('2d').getImageData(x - 2, y - 2, 4, 4).data; return [d[0], d[1], d[2], d[3]]; });
    assert(sun[3] > 200 && sun[0] > 240 && sun[1] > 180 && sun[2] < 200, 'солнце тёплой темы насыщенное и непрозрачное: ' + sun);
    assert(!/drawSun/.test(fs.readFileSync(R + 'pane.js', 'utf8')), 'второго солнца в слое панели нет (оно одно, в fx.js)');
    console.log('  ✓ прыжки белки и лягушки, крабы без прыжка, солнце видно');
  }

  // 6d) зверей можно брать мышью, носить и бросать; кнопки под ними не блокируются
  {
    for (const [th, type] of [['spring', 'frog'], ['autumn', 'squirrel'], ['warm', 'crab'], ['night', 'cat']]) {
      await theme(th, 600); await page.evaluate(() => SAPane._t.clear());
      const a = await page.evaluate(([t]) => SAPane._t.add(t, { at: .5, set: { st: 'idle', tm: 30 } }), [type]); await wait(200);
      const e0 = (await ents()).find(q => q.type === type);
      await page.mouse.move(e0.x, e0.y - 8); await wait(60);
      assert.strictEqual(await page.evaluate(() => document.documentElement.style.cursor), 'grab', type + ': курсор «рука» над зверем');
      await page.mouse.down(); await wait(80);
      for (let i = 0; i < 12; i++) { await page.mouse.move(e0.x + 20 + i * 25, e0.y - 120 - i * 6); await wait(16); }
      await wait(200); const h = (await ents()).find(q => q.type === type); assert(h && h.held, type + ': схвачен'); assert(Math.abs(h.x - (e0.x + 20 + 11 * 25)) < 40 && h.y < e0.y - 100, type + ': идёт за курсором: ' + JSON.stringify(h));
      await page.mouse.up(); await wait(1800);
      const d = (await ents()).find(q => q.type === type); assert(d && !d.held && d.st !== 'air', type + ': после броска приземлился и живёт дальше: ' + JSON.stringify(d));
    }
    await theme('cold', 600); await page.evaluate(() => SAPane._t.clear());
    console.log('  ✓ зверей можно брать, носить и бросать (лягушка, белка, краб, кот)');
  }

  // 6e) гладить зверей: доверчивые не убегают, под курсором без нажатия появляются сердечки; недоверчивые убегают как раньше
  {
    for (const [th, type] of [['night', 'cat'], ['spring', 'frog'], ['autumn', 'squirrel'], ['warm', 'crab']]) {
      await theme(th, 600); await page.evaluate(() => SAPane._t.clear());
      const a = await page.evaluate(([t]) => SAPane._t.add(t, { at: .5, set: { st: 'idle', tm: 30, trust: true, jt: 1e9 } }), [type]); await wait(250);
      const e0 = (await ents()).find(q => q.type === type); await page.mouse.move(e0.x - 40, e0.y - 12); await wait(60);
      for (let i = 0; i < 40; i++) { await page.mouse.move(e0.x - 14 + (i % 2) * 28, e0.y - 14 + (i % 3) * 3); await wait(30); }
      const h = await page.evaluate(() => SAPane.debug().hearts), e1 = (await ents()).find(q => q.type === type);
      assert(h >= 2, type + ': при поглаживании идут сердечки: ' + h); assert(Math.abs(e1.x - e0.x) < 10 && e1.st !== 'air', type + ': доверчивый зверь не убегает: ' + e0.x + ' → ' + e1.x + ' ' + e1.st);
      // с зажатой кнопкой это не «погладить» (это захват), без движения — сердечек нет
      await page.mouse.move(e0.x + 300, e0.y - 100); await wait(1800); const h2 = await page.evaluate(() => SAPane.debug().hearts); assert(h2 === 0, type + ': сердечки исчезают, когда курсор ушёл: ' + h2);
    }
    console.log('  ✓ зверей можно гладить: сердечки, доверчивые не убегают');
  }
  // 6f) курсор сметает наносы целиком: ничего не остаётся «приклеенным»
  {
    for (const th of ['cold', 'spring', 'autumn', 'warm']) {
      await theme(th, 600); await page.evaluate(() => { SAPane._t.clear(); SAPane._t.fill(5); }); await wait(150);
      const before = await page.evaluate(() => SAPane.debug().acc); assert(before > 100, th + ': есть что сметать: ' + before);
      for (let row = 0; row < 8; row++) for (let i = 0; i < 40; i++) { await page.mouse.move(60 + i * 29 * (row % 2 ? -1 : 1) + (row % 2 ? 1160 : 0), 70 + row * 100 + Math.sin(i / 3) * 20); await wait(7); }
      const after = await page.evaluate(() => SAPane.debug().acc); assert(after < before * .35, th + ': наносы сметены мышью (' + before + ' → ' + after + ')');
    }
    console.log('  ✓ мышь сметает снег, воду, листья и песок с поверхностей');
  }
  // 6c) мышь реально разбрасывает частицы в живом окне
  {
    await theme('cold', 800); await page.evaluate(() => SAPane._t.clear());
    const cnt = () => page.evaluate(() => { const c = document.getElementById('fx'); const r = c.width / innerWidth, x = c.getContext('2d'); return x ? 1 : 0; });
    const before = await page.evaluate(() => typeof SAField === 'object' && SAField.S.on);
    for (let i = 0; i < 40; i++) { await page.mouse.move(200 + i * 22, 300 + Math.sin(i / 3) * 40); await wait(12); }
    const act = await page.evaluate(() => ({ on: SAField.S.on, sp: Math.round(SAField.S.sp) })); assert(act.on && act.sp > 100, 'поле видит быстрое движение мыши: ' + JSON.stringify(act));
    await wait(700); assert((await page.evaluate(() => SAField.S.act)) === false, 'после остановки поток гаснет');
    for (const th of ['autumn', 'spring', 'cold', 'warm', 'night']) { await theme(th, 500); for (let i = 0; i < 25; i++) { await page.mouse.move(150 + i * 30, 250 + (i % 5) * 12); await wait(12); } }
    const hit = await page.evaluate(() => { const b = document.querySelector('button'); if (!b) return true; const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el && (el === b || b.contains(el) || el.contains(b)); }); assert(hit, 'слой погоды не перехватывает мышь');
    console.log('  ✓ курсор двигает частицы во всех темах и ничего не блокирует');
  }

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
