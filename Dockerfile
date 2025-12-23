FROM node:20-bookworm-slim AS base

WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY requirements.txt .
RUN python3 -m pip install --no-cache-dir --target /app/.deps -r requirements.txt
COPY web/package.json web/package-lock.json ./web/
WORKDIR /app/web
RUN npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/.deps /app/.deps
COPY . .
WORKDIR /app/web
RUN npm run build

FROM base AS runner
WORKDIR /app
COPY --from=deps /app/.deps /app/.deps
COPY web/package.json web/package-lock.json ./web/
WORKDIR /app/web
RUN npm ci --omit=dev
COPY --from=builder /app/web/.next /app/web/.next
COPY --from=builder /app/web/public /app/web/public
COPY --from=builder /app/web/next.config.js /app/web/next.config.js
COPY --from=builder /app/web/lib /app/web/lib
COPY --from=builder /app/web/app /app/web/app
WORKDIR /app
COPY src ./src
COPY monitor.py .
COPY config ./config
COPY requirements.txt .

EXPOSE 3000
CMD ["npm", "start", "--prefix", "web"]
