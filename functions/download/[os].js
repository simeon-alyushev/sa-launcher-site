// GET /download/windows|macos|linux -> редирект на файл из последнего GitHub Release.
// Если в самом свежем релизе файла для этой системы ещё нет (идёт загрузка) — отдаём файл из ближайшего предыдущего релиза.
import { findAsset, pick, json } from '../_gh.js';
export async function onRequestGet({ env, params }) {
  const os = String(params.os || '').toLowerCase();
  if (!pick[os]) return json({ error: 'unknown os' }, 404);
  try {
    const f = await findAsset(env, os, pick);
    if (!f) return json({ error: 'Файла для ' + os + ' пока нет ни в одном релизе' }, 404);
    return new Response(null, { status: 302, headers: { Location: f.asset.browser_download_url, 'Cache-Control': 'no-store' } });
  } catch (e) { return json({ error: String(e.message || e) }, 502); }
}
