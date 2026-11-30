# Деплой сайта (Cloudflare Pages)

Загрузите ВСЮ эту папку целиком (index.html + functions/). Если загрузить только index.html, функции пропадут и появится 404.

Переменные: Pages → Settings → Environment variables (Production):
- GITHUB_REPO = ваш-ник/ваш-репозиторий   (обязательно: из последнего Release берутся версия и установщик)
- CF_API_KEY = ключ CurseForge (Secret): каталог CurseForge и установка модпаков
- GITHUB_TOKEN = (необязательно, поднимает лимит GitHub API)
- MS_CLIENT_ID = (необязательно, свой Azure Client ID для входа Microsoft)

После добавления переменных сделайте Redeploy.
В репозитории должен быть опубликованный Release с .exe (Windows), .dmg (macOS), .AppImage/.deb (Linux).

Маршруты: /api/launcher, /download/{windows|macos|linux}, /api/search, /api/versions (Modrinth и CurseForge), /api/cf/files,
/api/ms/device + /api/ms/poll (вход Microsoft по коду), /api/ely/login (Ely.by).
