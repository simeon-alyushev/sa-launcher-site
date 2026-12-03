// Облик Voxlin в настоящем Chromium: острые углы, нижняя навигация, эффекты включаются и выключаются, неизменность работы.   node scripts/test-voxlin-ui.js
const assert = require('assert'), path = require('path');
let pw; try { pw = require('playwright'); } catch (_) { console.log('voxlin ui: пропущено (нет Playwright)'); process.exit(0); }
(async () => {
  const b = await pw.chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 800 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto('file://' + path.join(__dirname, '../preview/preview.html')); await page.waitForTimeout(1500);
  const ev = f => page.evaluate(f);
  assert.strictEqual(await ev(() => document.documentElement.dataset.theme), 'voxlin', 'тема по умолчанию — Voxlin');
  // острые углы везде
  const round = await ev(() => [...document.querySelectorAll('body *')].filter(e => { const c = getComputedStyle(e); return ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].some(k => parseFloat(c[k]) > 0); }).map(e => e.className || e.tagName).slice(0, 5));
  assert.deepStrictEqual(round, [], 'скруглений нет: ' + round.join(','));
  // навигация внизу
  const g = await ev(() => { const r = document.querySelector('#rail').getBoundingClientRect(), v = document.querySelector('#view').getBoundingClientRect(); return { railTop: r.top, viewBottom: v.bottom, h: innerHeight, labels: [...document.querySelectorAll('#rail .nav .nl')].length }; });
  assert(g.railTop >= g.viewBottom - 2 && g.railTop > g.h * .8, 'панель навигации под содержимым: ' + JSON.stringify(g)); assert(g.labels >= 5, 'у кнопок есть подписи');
  // фон и парение работают
  let d = await ev(() => VoxFX.debug()); assert(d.running && d.frags > 0 && d.fog > 0, 'фон-разлом анимируется: ' + JSON.stringify(d)); assert(d.floating >= 5, 'элементы парят: ' + d.floating);
  const amp = await ev(() => [...document.querySelectorAll('[data-vf]')].map(e => parseFloat(e.style.getPropertyValue('--fa')))); assert(amp.every(a => a >= 2 && a <= 9) && new Set(amp).size > 1, 'размах ≤ 9 px, разный по размеру');
  const ph = await ev(() => new Set([...document.querySelectorAll('[data-vf]')].map(e => e.style.getPropertyValue('--fp'))).size); assert(ph > 5, 'у элементов разные фазы: ' + ph);
  const an = await ev(() => getComputedStyle(document.querySelector('.rail .nav')).animationName); assert(/vxf|vxp/.test(an), 'анимация парения применена: ' + an);
  // выключатели
  await ev(() => { S.settings.fxFloat = false; applyTheme({ instant: true }); }); await page.waitForTimeout(100);
  assert.strictEqual(await ev(() => getComputedStyle(document.querySelector('.rail .logo')).animationName), 'none', 'парение выключено');
  await ev(() => { S.settings.fxBg = false; applyTheme({ instant: true }); }); assert.strictEqual(await ev(() => VoxFX.debug().running), false, 'анимация фона остановлена');
  await ev(() => { S.settings.fxBg = true; S.settings.anims = false; applyTheme({ instant: true }); }); assert.strictEqual(await ev(() => VoxFX.debug().running), false, '«Экономия ресурсов» выключает всё');
  await ev(() => { S.settings.anims = true; S.settings.fxFloat = true; S.settings.theme = 'cold'; applyTheme({ instant: true }); }); 
  assert.deepStrictEqual(await ev(() => [VoxFX.debug().running, document.documentElement.dataset.vx]), [false, '0'], 'в погодной теме фон-разлом не рисуется');
  // настройки: переключатели эффектов работают по клику
  await ev(() => { S.settings.theme = 'voxlin'; S.settings.fxGlow = true; applyTheme({ instant: true }); go('settings'); }); await page.waitForTimeout(600);
  const sw = page.locator('[data-fx="fxGlow"]'); assert.strictEqual(await sw.count(), 1, 'переключатель в настройках есть'); await sw.click(); await page.waitForTimeout(200);
  assert.strictEqual(await ev(() => S.settings.fxGlow), false, 'клик сохраняет выключение'); assert.strictEqual(await ev(() => document.documentElement.dataset.vxGlow), 'off', 'пульсация отключена');
  // «уменьшить анимацию» в системе
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ev(() => applyTheme({ instant: true })); assert.strictEqual(await ev(() => VoxFX.debug().running), false, 'reduced-motion выключает эффекты');
  assert.deepStrictEqual(errs, [], 'ошибок нет: ' + errs.join('; ')); await b.close(); console.log('voxlin ui: ok');
})().catch(e => { console.error(e); process.exit(1); });
