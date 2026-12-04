'use strict';
// Тестовые аккаунты Voxlin: выдаёт владелец (код → Worker), живут ровно 4 часа (срок назначает сервер) и сами удаляются.
// Это ОФЛАЙН-аккаунт: ник + локально вычисленный offline-UUID; к Microsoft/Mojang отношения не имеет и серверов с online-mode не пройдёт.
// Обычные аккаунты (Microsoft, Ely.by) не затрагиваются. Ограничение: после погашения кода локальный аккаунт живёт до конца срока, даже если запись на сервере удалена.
const crypto = require('crypto');
const MAX_MS = 4 * 3600e3 + 60e3;                           // потолок срока: даже подделав ответ сервера, больше 4 часов (+минута запаса) не получить
const NICK = /^[A-Za-z0-9_]{3,16}$/;

function offlineUuid(nick) {                                  // как в самом Minecraft: UUID v3 от "OfflinePlayer:<ник>"
  const h = crypto.createHash('md5').update('OfflinePlayer:' + nick, 'utf8').digest();
  h[6] = (h[6] & 0x0f) | 0x30; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex'); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
function make({ nick, expiresAt }, now = Date.now()) {
  if (!NICK.test(String(nick || ''))) throw new Error('err:testInvalid');
  const exp = Number(expiresAt); if (!Number.isFinite(exp) || exp <= now) throw new Error('err:testInvalid');
  const until = Math.min(exp, now + MAX_MS);
  return { p: 'test', id: offlineUuid(nick), name: nick, skin: null, expiresAt: until, testUntil: until, accessToken: '0' };
}
const isExpired = (a, now = Date.now()) => !!a && a.p === 'test' && !(a.testUntil > now);
// Удаляет просроченные тестовые аккаунты. Возвращает их id (пусто — ничего не изменилось).
function purge(store, now = Date.now()) {
  const dead = store.data.accounts.filter(a => a.p === 'test' && !(a.testUntil > now)).map(a => a.id);
  for (const id of dead) store.removeAccount(id);
  return dead;
}
module.exports = { offlineUuid, make, isExpired, purge, MAX_MS, NICK };
