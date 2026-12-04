// /api/health на сайте: показывает, что настроено, не раскрывая секреты.   node scripts/test-health-fn.mjs
import assert from 'assert';
import * as h from '../../functions/api/health.js';
let cf = 200;
globalThis.fetch = async url => String(url).includes('curseforge') ? { ok: cf === 200, status: cf, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ tag_name: 'v2.6.0', assets: [{}, {}] }) };
const run = async env => (await h.onRequestGet({ env })).json();
let j = await run({ CF_API_KEY: 'SECRETKEY', GITHUB_REPO: 'a/b', MS_CLIENT_ID: 'x', SESSION_SECRET: 's' });
assert.strictEqual(j.ok, true); assert.strictEqual(j.github.tag, 'v2.6.0'); assert(!JSON.stringify(j).includes('SECRETKEY'), 'ключ не попадает в ответ'); assert(!JSON.stringify(j).includes('"s"'), 'сессионный секрет не попадает в ответ');
j = await run({ GITHUB_REPO: 'a/b' }); assert.strictEqual(j.ok, false); assert(/не задан/.test(j.curseforge.reason), 'нет ключа — понятная причина'); assert.strictEqual(j.env.CF_API_KEY, false);
cf = 403; j = await run({ CF_API_KEY: 'bad', GITHUB_REPO: 'a/b' }); assert(/отклонил/.test(j.curseforge.reason), 'неверный ключ распознан'); assert.strictEqual(j.curseforge.status, 403);
cf = 200; j = await run({ CF_API_KEY: ' key\n', GITHUB_REPO: 'a/b' }); assert.strictEqual(j.curseforge.ok, true, 'пробелы срезаются'); assert.strictEqual(j.curseforge.keyHasSpaces, true);
j = await run({ CF_API_KEY: 'k' }); assert.strictEqual(j.github.ok, false, 'нет GITHUB_REPO — ошибка вместо падения');
console.log('OK health-fn');
