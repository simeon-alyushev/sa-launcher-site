// /api/changelog на сайте: текст релиза по версии (тег v2.5.6 или 2.5.6).   node scripts/test-changelog-fn.mjs
import assert from 'assert';
import * as ch from '../../functions/api/changelog.js';
const tags = { 'v2.5.6': { body: '* Первое\n* Второе' }, '2.5.5': { body: '* Старый тег без v' } };
globalThis.fetch = async url => { const t = String(url).split('/tags/')[1]; return tags[t] ? { ok: true, json: async () => tags[t] } : { ok: false, status: 404 }; };
const env = { GITHUB_REPO: 'a/b' }, get = v => ch.onRequestGet({ env, request: new Request('https://s/api/changelog?v=' + v) });
let r = await get('2.5.6'); assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).body, '* Первое\n* Второе');
r = await get('2.5.5'); assert.strictEqual((await r.json()).body, '* Старый тег без v', 'тег без v');
r = await get('9.9.9'); assert.strictEqual(r.status, 404);
r = await get('../etc'); assert.strictEqual(r.status, 400, 'мусор в версии отклоняется');
console.log('OK changelog-fn');
