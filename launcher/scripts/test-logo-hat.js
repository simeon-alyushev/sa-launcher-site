// Шапка/зонт/шарф сидят на самом рисунке логотипа и не уезжают, когда панель перерисовывается или окно меняет размер.   node scripts/test-logo-hat.js
const assert = require('assert'), path = require('path');
let pw; try { pw = require('playwright'); } catch (_) { console.log('logo-hat: пропущено (нет Playwright)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1200, height: 760 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html')); await page.waitForTimeout(1200);
  const ev = f => page.evaluate(f), wait = ms => page.waitForTimeout(ms);
  const geo = () => ev(() => { const l = document.querySelector('.rail .logo').getBoundingClientRect(), a = document.getElementById('wx-acc').getBoundingClientRect(), h = document.querySelector('#wx-acc .ht, #wx-acc img'); return { l: [l.left, l.top, l.width, l.height], a: [a.left, a.top, a.width, a.height], hat: h && (() => { const r = h.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })(), anim: getComputedStyle(document.querySelector('.rail .logo')).animationName }; });
  await ev(() => { S.settings.fxWx = false; setS({ theme: 'night' }); }); await wait(2500);
  let g = await geo(); assert(g.hat, 'шапка на месте');
  const check = (g, m) => {
    const cubeTop = g.l[1] + g.l[3] * .145, cx = g.l[0] + g.l[2] * .5;
    assert(Math.abs(g.a[1] - cubeTop) < 1.5, m + ': слой аксессуаров начинается у верха рисунка, а не у края картинки (' + g.a[1].toFixed(1) + ' vs ' + cubeTop.toFixed(1) + ')');
    assert(Math.abs(g.a[0] + g.a[2] / 2 - cx) < 3, m + ': по центру логотипа');
    assert(g.hat[1] + g.hat[3] > cubeTop - 3 && g.hat[1] + g.hat[3] < cubeTop + g.l[3] * .35, m + ': шапка сидит на верхушке логотипа, а не парит над панелью');
  };
  check(g, 'после включения'); assert.strictEqual(g.anim, 'none', 'логотип не качается, поэтому шапка не отстаёт');
  await ev(() => { go('library'); }); await wait(300); check(await geo(), 'после смены вкладки');
  await page.setViewportSize({ width: 900, height: 700 }); await wait(500); check(await geo(), 'после изменения окна');
  await ev(() => { renderRail(); }); await wait(200); check(await geo(), 'после перерисовки панели');
  // очки (солнечная погода) — ровно посередине рисунка, а не у нижнего края
  await ev(() => setS({ theme: 'warm' })); await wait(3500);
  const d = await ev(() => { const l = document.querySelector('.rail .logo').getBoundingClientRect(), g = document.querySelector('#wx-acc .sg').getBoundingClientRect(), L = l.width * .984; return { dy: ((g.top + g.height / 2) - (l.top + l.height * (.145 + .365))) / L, dx: ((g.left + g.width / 2) - (l.left + l.width * (.012 + .492))) / L }; });
  assert(Math.abs(d.dy) < .04 && Math.abs(d.dx) < .03, 'очки по центру рисунка: ' + JSON.stringify(d));
  assert.deepStrictEqual(errs, [], errs.join('; ')); await b.close(); console.log('logo-hat: ok');
})().catch(e => { console.error(e); process.exit(1); });
