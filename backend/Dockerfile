FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4322

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY seed-content ./seed-content

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 4322
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4322/api/health || exit 1

CMD ["node", "src/server.mjs"]
