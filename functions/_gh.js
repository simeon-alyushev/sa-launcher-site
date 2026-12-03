// Общие помощники: последний GitHub Release. Репозиторий задаётся переменной GITHUB_REPO (например "user/sa-launcher").
// Необязательно: GITHUB_TOKEN (поднимает лимит GitHub API с 60 до 5000 запросов в час).
// Заголовки и репозиторий общие для запросов к GitHub
export function gh(env) {
  const repo = String(env.GITHUB_REPO || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('GITHUB_REPO не задан (Pages → Settings → Environment variables), пример: user/sa-launcher');
  return { repo, headers: { 'User-Agent': 'SA-Launcher-Site', Accept: 'application/vnd.github+json', ...(env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + env.GITHUB_TOKEN } : {}) } };
}
// Файл для ОС: из последнего релиза, а если он только что опубликован и файлы ещё грузятся (или сборка под эту ОС не вышла) —
// из ближайшего предыдущего релиза, где такой файл есть. Возвращает { asset, release, fallback }.
export async function findAsset(env, os, list) {
  const { repo, headers } = gh(env);
  const r = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, { headers, cf: { cacheTtl: 60, cacheEverything: true } });
  if (!r.ok) throw new Error('GitHub: HTTP ' + r.status);
  const rels = (await r.json()).filter(x => !x.draft && !x.prerelease);
  for (let k = 0; k < rels.length; k++) { const a = (rels[k].assets || []).find(list[os]); if (a) return { asset: a, release: rels[k], fallback: k > 0 }; }
  return null;
}
export async function latestRelease(env) {
  const repo = String(env.GITHUB_REPO || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('GITHUB_REPO не задан (Pages → Settings → Environment variables), пример: user/sa-launcher');
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { 'User-Agent': 'SA-Launcher-Site', Accept: 'application/vnd.github+json', ...(env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + env.GITHUB_TOKEN } : {}) },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!r.ok) throw new Error('GitHub: HTTP ' + r.status + (r.status === 404 ? ' (нет опубликованного релиза или репозиторий приватный)' : ''));
  return r.json();
}
export const pick = {
  windows: a => /\.exe$/i.test(a.name) && !/blockmap/i.test(a.name),
  macos: a => /\.dmg$/i.test(a.name),
  linux: a => /\.AppImage$/i.test(a.name) || /\.deb$/i.test(a.name)
};
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
