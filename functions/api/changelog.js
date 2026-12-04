// GET /api/changelog?v=2.5.6 -> { version, body } — текст GitHub Release этой версии (тег v2.5.6 или 2.5.6) для окна «Что нового» в лаунчере
import { gh, json } from '../_gh.js';
export async function onRequestGet({ env, request }) {
  const v = String(new URL(request.url).searchParams.get('v') || '').replace(/^v/i, '');
  if (!/^[\w.-]{1,32}$/.test(v)) return json({ error: 'bad version' }, 400);
  try {
    const { repo, headers } = gh(env);
    for (const tag of ['v' + v, v]) {
      const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers, cf: { cacheTtl: 300, cacheEverything: true } });
      if (r.ok) { const d = await r.json(); return json({ version: v, body: String(d.body || '') }); }
    }
    return json({ version: v, body: '' }, 404);
  } catch (e) { return json({ error: String(e.message || e) }, 502); }
}
