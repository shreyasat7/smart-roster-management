# Deployment

The app builds to a standalone Next.js server and stores its data in a single
SQLite file. There are no secrets and no external services to provision.

## Environment

Every variable is documented in `.env.example`. None of them is a credential.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `file:./dev.db` | SQLite path. Use an absolute path on a mounted volume in production. |
| `PORT` | `3000` | HTTP port. |
| `AUTO_SEED_IF_EMPTY` | `true` | Load the sample dataset on first boot **only when the database is empty**. Never overwrites data. |
| `OPS_ACTOR_NAME` | `ops.manager` | Name recorded in the audit log for actions taken through the UI. |

## Local

```bash
npm install
cp .env.example .env
npm run setup     # prisma generate + db push + seed
npm run dev
```

## Production, without Docker

```bash
npm ci
npm run build
npm run start:prod
```

`start:prod` runs `scripts/bootstrap.ts` first, which syncs the schema and
seeds **only if the database has no employees**, then starts the server. It is
safe to run on every boot.

## Docker

```bash
docker build -t smart-roster .
docker run -p 3000:3000 -v roster-data:/data smart-roster
```

The named volume at `/data` is what makes the data survive a redeploy. Without
it, every container start begins from the seeded sample data again.

## Render

`render.yaml` is a complete blueprint: Docker runtime, a 1 GB disk mounted at
`/data`, and a health check on `/api/health`. Point Render at the repository
and it provisions from that file.

The same shape works on Fly.io or Railway — the only requirements are a
persistent volume and `DATABASE_URL` pointing into it.

## Moving to PostgreSQL

Every query goes through Prisma and no raw SQL is used, so:

1. Change the `datasource` provider in `prisma/schema.prisma` to `postgresql`.
2. Set `DATABASE_URL` to the connection string.
3. `npx prisma migrate deploy`.

No application code changes.

## Health check

`GET /api/health` returns `200` with a JSON body once the database is
reachable. Use it as the readiness probe.

## Operational notes

- **Backups**: the database is one file. Copy it, or snapshot the volume.
- **Resetting the demo data**: `npm run db:reset` wipes and reseeds. It is
  destructive, and is the only command here that is.
- **Logs**: generation, publishing, manual edits, rollbacks and configuration
  changes are all written to the in-app change history as well as stdout.
