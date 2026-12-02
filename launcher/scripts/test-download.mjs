import assert from 'assert';
import { findAsset, pick } from '../../functions/_gh.js';
import * as dl from '../../functions/download/[os].js';
const rels = [
  { tag_name: 'v2.5.4', assets: [{ name: 'source.zip' }] },                                   // только что опубликован, файлы ещё грузятся
  { tag_name: 'v2.5.3', assets: [{ name: 'SA-Launcher-Setup-2.5.3.exe', browser_download_url: 'https://x/2.5.3.exe' }, { name: 'a.exe.blockmap' }, { name: 'SA.AppImage', browser_download_url: 'https://x/a.AppImage' }] },
  { tag_name: 'v2.5.2-rc', prerelease: true, assets: [{ name: 'rc.exe', browser_download_url: 'https://x/rc.exe' }] }
];
globalThis.fetch = async () => ({ ok: true, json: async () => rels });
const env = { GITHUB_REPO: 'a/b' };
let f = await findAsset(env, 'windows', pick); assert(f.fallback && f.asset.browser_download_url === 'https://x/2.5.3.exe', 'берём из предыдущего');
rels[0].assets.push({ name: 'SA-Launcher-Setup-2.5.4.exe', browser_download_url: 'https://x/2.5.4.exe' });
f = await findAsset(env, 'windows', pick); assert(!f.fallback && f.asset.browser_download_url === 'https://x/2.5.4.exe', 'свежий релиз, когда файл появился');
assert.strictEqual(await findAsset(env, 'macos', pick), null, 'macOS-файла нет нигде');
const r = await dl.onRequestGet({ env, params: { os: 'windows' } }); assert(r.status === 302 && r.headers.get('Location') === 'https://x/2.5.4.exe');
const m = await dl.onRequestGet({ env, params: { os: 'macos' } }); assert(m.status === 404);
const u = await dl.onRequestGet({ env, params: { os: 'amiga' } }); assert(u.status === 404);
console.log('OK download');
