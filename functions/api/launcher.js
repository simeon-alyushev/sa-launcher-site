// GET /api/launcher -> { version, url: { windows, macos, linux } }  (последний GitHub Release; чего нет в нём — берём из предыдущего)
import { findAsset, pick, json } from '../_gh.js';
export async function onRequestGet({ env }) {
  try {
    const url = {}; let version = '';
    for (const os of Object.keys(pick)) { const f = await findAsset(env, os, pick); if (f) { url[os] = f.asset.browser_download_url; if (!version || (!f.fallback)) version = String(f.release.tag_name || '').replace(/^v/i, ''); } }
    return json({ version, url });
  } catch (e) { return json({ error: String(e.message || e) }, 502); }
}
