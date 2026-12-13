# ---------------------------------------------------------------------------
# Smart Roster Management System
#
# Two stages: build the standalone Next.js bundle, then ship a slim runtime.
# SQLite lives on a mounted volume at /data so it survives a redeploy.
# ---------------------------------------------------------------------------

FROM node:22-alpine AS builder
WORKDIR /app

# Install dependencies against the lockfile for a reproducible build.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# `npm run build` runs `prisma generate` first, so the client matches the schema.
# A throwaway URL is enough: nothing connects at build time.
ENV DATABASE_URL="file:/tmp/build.db"
RUN npm run build


FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_URL="file:/data/roster.db"
ENV AUTO_SEED_IF_EMPTY=true

# The standalone output carries its own minimal node_modules.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Needed at runtime by the bootstrap step: schema, seed, migration CLI.
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/node_modules/tsx ./node_modules/tsx
COPY --from=builder /app/node_modules/.bin ./node_modules/.bin

RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 3000

# Sync the schema, seed only if the database is empty, then serve.
CMD ["sh", "-c", "npx tsx scripts/bootstrap.ts && node server.js"]
