# Календарь встреч

Сайт (`index.html`) + функции Vercel (`api/`). Настройки в Vercel → Project → Settings → Environment Variables:

| Переменная | Что это |
|---|---|
| `ADMIN_PASSWORD` | пароль админки (проверяется на сервере) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | уведомления в Telegram (токен от @BotFather и id чата) |
| `NTFY_TOPIC` | (необязательно) push через приложение ntfy |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | появляются сами после Storage → Upstash Redis → Connect Project |

После изменения переменных нужен Redeploy. Админка: `https://<сайт>/#admin`.
