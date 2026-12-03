'use strict';
// «Что нового»: окно после обновления лаунчера, один раз на версию.
const cmp = (a, b) => { const x = String(a).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n) || 0), y = String(b).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n) || 0); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1; return 0; };

// Показывать ли окно: только при обновлении на более новую версию. Первая установка и откат на старую версию — нет.
// Возвращает { show, remember } — remember: что записать как «последняя виденная версия».
function decide({ last, current, fresh }) {
  if (!current) return { show: false, remember: null };
  if (fresh || !last) return { show: false, remember: current };
  if (cmp(current, last) > 0) return { show: true, remember: current };
  return { show: false, remember: cmp(current, last) < 0 ? current : null };
}

// Текст релиза GitHub → список пунктов. Понимает автозаметки («* Заголовок by @user in https://…/pull/9») и обычные списки.
function parseNotes(body, max = 15) {
  const out = [];
  for (const raw of String(body || '').split(/\r?\n/)) {
    const m = raw.match(/^\s*[*\-•]\s+(.+?)\s*$/); if (!m) continue;
    let t = m[1];
    if (/^(full changelog|new contributors?)/i.test(t) || /made their first contribution/i.test(t)) continue;
    const pr = (t.match(/\/pull\/(\d+)/) || [])[1];
    t = t.replace(/\s+by\s+@[\w-]+(\s+in\s+\S+)?\s*$/i, '').replace(/\s+in\s+https?:\/\/\S+$/i, '').replace(/\*\*|`/g, '').trim();
    if (t && !out.some(x => x.text === t)) out.push({ text: t, pr: pr ? +pr : null });
    if (out.length >= max) break;
  }
  return out;
}
module.exports = { decide, parseNotes, cmp };
