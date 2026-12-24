# Календарь встреч

Сайт (`index.html`) + функции Vercel (`api/`). Настройки в Vercel → Project → Settings → Environment Variables:

| Переменная | Что это |
|---|---|
| `ADMIN_PASSWORD` | пароль админки (проверяется на сервере) |
| `NTFY_TOPIC` | секретное имя темы для push-уведомлений через приложение ntfy |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | появляются сами после Storage → Upstash Redis → Connect Project |

После изменения переменных нужен Redeploy. Админка: `https://<сайт>/#admin`.
