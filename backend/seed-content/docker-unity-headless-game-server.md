---
title: "Dockerize a Lightweight Game Backend API for Unity Clients"
description: "Package a stateless Node or C# game leaderboard and auth API into a lean multi-stage Docker container ready for DigitalOcean or VPS deployment."
pubDate: 2026-11-22
category: cloud-devops
tags: ["docker", "devops", "digitalocean", "unity"]
hasAffiliateLinks: true
draft: false
---

Shipping a Unity game backend inside a bloated 1 GB container slows down rollbacks, eats RAM on small droplets, and leaves root credentials exposed. A multi-stage `Dockerfile` cuts the runtime image below 140 MB while running as a non-root user.

## Lean Multi-Stage Dockerfile for Game APIs

Use a builder stage to compile dependencies and copy only the runtime artifacts into a minimal `alpine` or `slim` image:

```dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=deps /app/node_modules ./node_modules
COPY src ./src
COPY package.json ./

USER appuser
EXPOSE 8080
CMD ["node", "src/server.js"]
```

## Deploy to a Small Cloud Droplet

For small indie multiplayer lobbies, leaderboards, or receipt validation, a single entry-level <a href="/go/digitalocean" rel="sponsored nofollow noopener" target="_blank">DigitalOcean</a> droplet running Docker Compose behind Nginx handles thousands of requests per minute cleanly.

```bash
docker build -t game-api:latest .
docker run -d --name game-api --restart unless-stopped -p 127.0.0.1:8080:8080 game-api:latest
```

Bind the container to `127.0.0.1:8080` and terminate TLS at Nginx—the same Nginx setup can also serve your [Google Play app-ads.txt file](/blog/play-store-app-ads-txt-digitalocean).

## FAQ

### Should I run Unity Dedicated Server inside the same container?

Keep stateless REST APIs (auth, leaderboards, remote config) separate from stateful headless Unity server instances so API deploys never disconnect active matches.

### How do I pass secrets safely at runtime?

Inject `JWT_SECRET` and database URLs via `--env-file` or host environment variables—never bake `.env` files into a Docker image layer with `COPY`.
