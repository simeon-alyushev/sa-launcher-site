// Переходы Voxlin в настоящем Chromium: куб между страницами, пересборка при смене погоды, глитч только при появлении животного.   node scripts/test-voxlin-fx.js
const assert = require('assert'), path = require('path');
let pw; try { pw = require('playwright'); } catch (_) { console.log('voxlin fx: пропущено (нет Playwright)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html?fx=1')); await page.waitForTimeout(1500);
  const ev = f => page.evaluate(f), wait = ms => page.waitForTimeout(ms), tr = () => ev(() => { const c = document.getElementById('vx-tr'); return { shown: !!c && c.style.display === 'block', hide: document.documentElement.classList.contains('vx-hide'), gl: document.documentElement.classList.contains('vx-gl'), hud: +((document.getElementById('vx-hud') || { style: {} }).style.opacity || 0) }; });
  const inked = () => ev(() => { const c = document.getElementById('vx-tr'); if (!c || c.style.display !== 'block') return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 64) if (d[i] > 20) n++; return n; });

  // ---- куб между страницами ----
  const before = await ev(() => document.querySelector('#view').innerHTML.length);
  await ev(() => go('library')); await wait(60);
  let s = await tr(); assert(s.shown && s.hide, 'куб запущен, страница уходит: ' + JSON.stringify(s));
  assert.strictEqual(await ev(() => S.view), 'library', 'вкладка переключается сразу'); assert.strictEqual(await ev(() => document.querySelector('#rail .nav.on').dataset.go), 'library', 'подсветка вкладки сразу');
  await wait(330); assert((await inked()) > 30, 'куб нарисован');
  assert.strictEqual(await ev(() => document.querySelector('#view').innerHTML.length), before, 'старая страница ещё на месте до взрыва');
  await wait(700); assert.notStrictEqual(await ev(() => document.querySelector('#view').innerHTML.length), before, 'после взрыва собрана новая страница');
  await wait(1000); s = await tr(); assert(!s.shown && !s.hide, 'переход завершён и всё убрано: ' + JSON.stringify(s));
  // быстрые переключения: прежний переход доигрывается, итог — последняя страница
  await ev(() => { go('discover'); setTimeout(() => go('skins'), 90); }); await wait(250); await ev(() => go('home')); await wait(2300);
  s = await tr(); assert(!s.shown && !s.hide, 'после серии переключений чисто'); assert.strictEqual(await ev(() => document.querySelector('#rail .nav.on').dataset.go), 'home', 'итог — последняя выбранная страница');
  // главный поток отзывчив: кадры идут и во время перехода
  const frames = await ev(() => new Promise(r => { let n = 0, t0 = performance.now(); go('settings'); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); }));
  assert(frames > 20, 'во время куба идут кадры: ' + frames); await wait(1800);
  // выключатель
  await ev(() => { S.settings.fxCube = false; go('library'); }); assert.strictEqual((await tr()).shown, false, 'с выключенным переходом всё мгновенно');
  assert.strictEqual(await ev(() => document.querySelector('#rail .nav.on').dataset.go), 'library'); await ev(() => { S.settings.fxCube = true; });

  // ---- смена погоды ----
  await ev(() => { S.settings.theme = 'voxlin'; applyTheme({ instant: true }); }); await wait(500);
  await ev(() => setS({ theme: 'cold' })); await wait(250);
  s = await tr(); assert(s.shown, 'пересборка запущена'); assert.notStrictEqual(await ev(() => document.documentElement.dataset.theme), 'cold', 'тема меняется под чёрным экраном, а не сразу');
  await wait(400); const dk = await ev(() => { const c = document.getElementById('vx-tr'), d = c.getContext('2d').getImageData(600, 400, 1, 1).data; return d[3]; }); assert(dk > 200, 'экран почти чёрный: ' + dk);
  await wait(1500); assert((await inked()) > 200, 'кубики вращаются и тают'); assert.strictEqual(await ev(() => document.documentElement.dataset.theme), 'cold', 'новая погода применена');
  s = await tr(); assert(s.gl && s.hud > 0, 'идёт намеренный глитч с подписью: ' + JSON.stringify(s));
  await wait(5200); s = await tr(); assert(!s.shown && !s.gl, 'через несколько секунд глитч исчез: ' + JSON.stringify(s));
  assert.strictEqual(await ev(() => document.documentElement.style.getPropertyValue('--gx')), '', 'сдвиг убран');
  // без глитча — только кубики
  await ev(() => { S.settings.fxGlitch = false; }); await ev(() => setS({ theme: 'night' })); await wait(2500); s = await tr(); assert(!s.gl && !s.hud, 'глитч выключен — помех нет');
  await wait(1800); assert.strictEqual((await tr()).shown, false, 'переход закончился раньше'); await ev(() => { S.settings.fxGlitch = true; });
  await ev(() => setS({ theme: 'voxlin' })); await wait(300); await ev(() => { VoxFX.settle(); }); await wait(900);

  // ---- глитч только при появлении животного ----
  await ev(() => { S.settings.fxWx = false; S.settings.fxCube = false; setS({ theme: 'night' }); }); await wait(2500);
  const probe = async (gl) => page.evaluate((gl) => { SAPane._t.clear(); SAPane._t.add('cat', { at: .5, set: { st: 'idle', tm: 99, gl } }); const e = SAPane._t.ents()[0]; return new Promise(r => setTimeout(() => { const c = document.getElementById('wx-pane'), x = c.getContext('2d'), d = c.width / innerWidth, w = 120 * d, im = x.getImageData(Math.max(0, Math.round((e.x - 60) * d)), Math.max(0, Math.round((e.y - 70) * d)), w, 80 * d).data; let n = 0; for (let i = 3; i < im.length; i += 4) if (im[i] > 30) n++; r({ n, gl: e.gl }); }, 90)); }, gl);
  const normal = await probe(undefined), spawning = await probe(0);
  assert(normal.n > 300, 'обычное животное нарисовано: ' + normal.n); assert(spawning.n < normal.n * .75, `при появлении животное «собирается» из блоков (${spawning.n} < ${normal.n})`);
  await wait(1100); assert((await ev(() => SAPane._t.ents()[0].gl)) >= .8, 'появление закончилось'); await ev(() => { S.settings.fxGlitch = false; }); const off = await probe(0); assert(off.n > normal.n * .8, 'с выключенным глитчем животное сразу целое: ' + off.n);
  assert.deepStrictEqual(errs, [], 'ошибок нет: ' + errs.join('; ')); await b.close(); console.log('voxlin fx: ok');
})().catch(e => { console.error(e); process.exit(1); });
