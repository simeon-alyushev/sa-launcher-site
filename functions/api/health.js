// GET /api/health — проверка настроек сервера для владельца: что задано (значения секретов НЕ показываются) и отвечают ли CurseForge и GitHub.
import { json } from '../_cf.js';
import { gh } from '../_gh.js';
const has = v => typeof v === 'string' && v.trim() !== '';
export async function onRequestGet({ env }) {
  const out = { site: 'Voxlin', time: new Date().toISOString(), env: {}, problems: [] };
  for (const k of ['CF_API_KEY', 'GITHUB_REPO', 'GITHUB_TOKEN', 'MS_CLIENT_ID', 'SESSION_SECRET']) out.env[k] = has(env[k]);
  out.env.GITHUB_REPO_VALUE = has(env.GITHUB_REPO) ? String(env.GITHUB_REPO).trim() : null;   // это не секрет
  // CurseForge
  if (!has(env.CF_API_KEY)) { out.curseforge = { ok: false, reason: 'ключ CF_API_KEY не задан (или добавлен после последнего деплоя — нужен повторный деплой)' }; out.problems.push('curseforge'); }
  else {
    const spaces = env.CF_API_KEY !== env.CF_API_KEY.trim();
    try {
      const r = await fetch('https://api.curseforge.com/v1/games/432', { headers: { 'x-api-key': env.CF_API_KEY.trim(), Accept: 'application/json', 'User-Agent': 'Voxlin-Site' } });
      out.curseforge = { ok: r.ok, status: r.status, reason: r.ok ? '' : r.status === 403 || r.status === 401 ? 'CurseForge отклонил ключ: он неверный, отозван или скопирован не полностью' : 'CurseForge ответил HTTP ' + r.status, keyHasSpaces: spaces || undefined };
    } catch (e) { out.curseforge = { ok: false, reason: 'нет связи с CurseForge: ' + String(e.message || e).slice(0, 80) }; }
    if (!out.curseforge.ok) out.problems.push('curseforge'); else if (spaces) out.problems.push('curseforge: в ключе пробелы или перенос строки — сайт их срезает, но лучше пересохранить');
  }
  // GitHub (релизы для кнопок скачивания)
  try {
    const { repo, headers } = gh(env), r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
    const j = r.ok ? await r.json() : null;
    out.github = { ok: r.ok, status: r.status, tag: j && j.tag_name, files: j ? (j.assets || []).length : 0, reason: r.ok ? '' : r.status === 403 ? 'лимит GitHub API: добавьте переменную GITHUB_TOKEN (обычный токен без прав)' : r.status === 404 ? 'нет опубликованного релиза или репозиторий не найден: проверьте GITHUB_REPO' : 'GitHub ответил HTTP ' + r.status };
  } catch (e) { out.github = { ok: false, reason: String(e.message || e).slice(0, 120) }; }
  if (!out.github.ok) out.problems.push('github');
  out.ok = out.problems.length === 0;
  return json(out, 200, 'no-store');
}
