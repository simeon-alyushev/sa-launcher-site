# SA Backend (Cloudflare Workers + D1) — бесплатный тариф

Что делает: подтверждает владельца (UUID от Mojang), даёт панели владельца API, хранит удалённую конфигурацию (имена сборок SA, ссылки), выдаёт тестовые аккаунты на 4 часа, шлёт объявления в Discord.

## Развёртывание (один раз, ~10 минут)
1. Аккаунт на cloudflare.com (бесплатно, карта не нужна).
2. `cd worker && npm install`
3. `npx wrangler login`
4. `npx wrangler d1 create sa-backend` → скопируйте `database_id` в `wrangler.toml`.
5. `npm run db:init` (создаёт таблицы из `schema.sql`; для локальной проверки — `npm run db:init -- --local`).
6. Секреты:
   - `npx wrangler secret put OWNER_UUID` — ваш UUID Minecraft (с дефисами или без; ник не подходит);
   - `npx wrangler secret put SESSION_SECRET` — случайная строка ≥ 32 символов (например, `openssl rand -hex 32`);
   - (необязательно) `npx wrangler secret put DISCORD_WEBHOOK` — URL вебхука `https://discord.com/api/webhooks/…`.
7. `npm run deploy` → получите адрес вида `https://sa-backend.<имя>.workers.dev`.
8. В `launcher/package.json` впишите `"backend": { "url": "https://sa-backend.<имя>.workers.dev" }` и пересоберите лаунчер.

Если `OWNER_UUID` не задан или неверен, владельца нет вообще (сервер закрыт «по умолчанию»).

## Безопасность в двух словах
- UUID берётся только из ответа Mojang на токен игрока; ник и всё, что присылает клиент, прав не дают.
- Сессия — подписанный токен на 1 час; выход отзывает все ранее выданные. Права владельца перепроверяются при каждом запросе.
- Тестовые коды хранятся только как SHA-256; ответ на неверный/просроченный код одинаков; перебор ограничен.
- Ограничение частоты запросов в D1, секреты не попадают в журнал аудита и в ответы об ошибках.

## Лимиты бесплатного тарифа
Workers — 100 000 запросов в сутки, D1 — 5 млн чтений и 100 тыс. записей в сутки. Лаунчер запрашивает публичную конфигурацию раз в 30 минут и при запуске; ответ кэшируется на 60 с.

## Тесты
`node launcher/scripts/test-worker.js` (Worker + настоящий SQLite, Mojang/Discord подставные) и `node launcher/scripts/test-backend.js` (клиент лаунчера ↔ настоящий код Worker).
