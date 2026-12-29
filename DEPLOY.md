# Деплой

Репозиторий: https://github.com/Andre9912/svoyak-newyear

## Важно про Vercel

Это приложение использует **Socket.IO** (постоянные WebSocket-соединения).
Vercel serverless **плохо подходит** для этого: соединения обрываются, нет sticky sessions.

### Рекомендуемые платформы

1. **Railway** — https://railway.app (проще всего: New Project → Deploy from GitHub)
2. **Render** — https://render.com (Web Service, Node)
3. **Fly.io**
4. Любой VPS (Timeweb, Selectel, DigitalOcean) + `npm start` + nginx

### Локально

```bash
git clone https://github.com/Andre9912/svoyak-newyear.git
cd svoyak-newyear
npm install
npm start
```

Полный исходный код также лежит в рабочей папке проекта.
