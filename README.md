# Tasker

Plan trips and events with friends: shared task/shopping lists, claims, an activity log.
People log in with their email address (not verified, so there is no password reset by email yet).
See [DESIGN.md](DESIGN.md) for the model and scope.

**Status:** accounts, events, shared invite link, items list (single / everyone-brings-their-own / split amount),
take, release, reassign, done, "My stuff" and "Unclaimed" views, progress bar, camping template and the
activity log are done. Pages update by themselves every few seconds, and a "Who did what" feed, row tags and per-item history show who changed what. Next: notifications, costs.

- Lists can be pasted or uploaded as CSV and exported again (see DESIGN.md, "CSV import / export").

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # domain tests (in-memory Postgres)
```

With no `DATABASE_URL`, an embedded Postgres (PGlite) stores data in `.data/`. Dev only.

## Deploy (Vercel + Neon)

1. Create a Postgres database at neon.tech and copy its connection string.
2. Import this repo in Vercel and set `DATABASE_URL` to that string, and `APP_URL` to your public site URL
   (e.g. `https://tasker-zeta-sage.vercel.app`; change it when you add a custom domain). Invite links use it.
3. Deploy. Migrations in `drizzle/` run automatically on first request.

After changing `src/db/schema.ts`, run `npm run db:generate` and commit the new migration.

## Known limits

- Login throttling is in-memory, so it is per server instance. On serverless it slows
  guessing but does not strictly cap it. Move it to the database if that matters.
- Invite token is the only credential for joining: owners can regenerate it at any time.
