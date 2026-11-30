// Запускает ВСЕ тесты по очереди, не останавливаясь на первом падении, и в конце печатает итог.
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const pkg = require('../package.json');
const files = ['check.js', ...fs.readdirSync(__dirname).filter(f => /^test-.*\.js$/.test(f) && f !== 'test-all.js').sort()];
const failed = [];
for (const f of files) {
  console.log('\n=== ' + f);
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit' });
  if (r.status !== 0) failed.push(f);
}
console.log('\n==== ИТОГ: ' + (files.length - failed.length) + '/' + files.length + ' прошли');
if (failed.length) { console.log('ПАДАЮТ: ' + failed.join(', ')); process.exit(1); }
