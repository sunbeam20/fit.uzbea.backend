# StockOps API (fit.uzbea backend)

**[Live demo](https://fit-uzbea-frontend.vercel.app)** · **[Web app repository](https://github.com/sunbeam20/fit.uzbea.frontend)** (screenshots there)

Express 5 + Prisma 6 + PostgreSQL API for StockOps, an inventory and point-of-sale app.

- **Stock that adds up:** every sale, return, exchange, purchase and repair moves stock through one inventory service, inside a database transaction
- **Serial numbers:** each unit is tracked from purchase to sale, return or repair
- **Role-based access:** named policies on every write route, with a test that records who may call what
- **Reports:** profit, dues, stock, sales, purchases, returns, repairs and expenses

The product rules live in `docs/STOCKOPS_REBUILD_SPEC.md` (workspace `docs/`); this README covers running and changing the code.

## Run locally

```bash
cd server
cp .env.example .env          # set DATABASE_URL, JWT_SECRET (16+ characters), CORS_ORIGINS
npm install                   # also runs prisma generate
npx prisma migrate deploy
npm run seed                  # empty databases only
npm run dev                   # http://127.0.0.1:3001 (restarts on changes in src/)
```

- Health check: `GET /api/health` returns `{ ok: true, db: "up" }`.
- The server refuses to start without `DATABASE_URL` and a `JWT_SECRET` of at least 16 characters (`src/config/env.ts`).

**Seed accounts** (local only): `admin@example.com` / `admin123` (Super Admin). The seed output lists the others (manager, sales, technician, purchase, inventory, accountant).

**Reset the local database:** `npm run db:reset` drops all data, re-applies the migrations and re-seeds. Never run it against a shared database.

## Checks

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc` for `src/` and `test/` |
| `npm test` | Vitest against the database in `DATABASE_URL`. Tests roll back or clean up their own rows. |
| `npm run ci` | Typecheck, build and tests. CI (`.github/workflows/ci.yml`) runs it on a fresh Postgres after `migrate deploy` and `seed`. |

The workspace also has end-to-end checks that need the API running: `node .tools/crud-verifier/run.mjs` and `node .tools/run-full-audit.mjs`.

## Code layout

```
server/src/
  index.ts / app.ts      start-up; Express app, route table, CORS, error handler
  config/env.ts          validated environment
  auth/                  JWT, authenticate / authorize, roles.ts (aliases + POLICIES, spec §8)
  inventory/             every stock change: STOCK_EVENTS (spec §5.2), applyStockEvent,
                         receiveStock / reverseReceive, service take-in / release, reconcile
  lib/                   prisma (single client), errors (AppError → JSON), validate (zod),
                         docNumber (atomic SALE-00001 style numbers), http (shared schemas)
  modules/<area>/        routes · controller · service · schema per area:
                         categories, customers, suppliers, products, sales (+ POS),
                         purchases (+ returns), returns (sales returns, exchanges),
                         services, expenses, dashboard, users (auth, users, permissions)
server/test/             unit and integration tests (Vitest); fixtures/route-access.json
server/prisma/           schema and migrations (migrations only add; never edit an applied one)
```

**Rules of the road**
- **Stock changes only through `inventory/`,** inside the caller's transaction. It locks the product and serial rows, so concurrent sales can't oversell.
- **Document numbers come from `nextDocNumber(kind, tx)`.** Never use `max + 1`.
- **Validate every request body, query and params** with a zod schema via `validate()`.
- **Throw `AppError`** (or `badRequest` / `notFound`) with a message a user can read. Raw database errors are logged, never sent to the client.
- **Mutating routes use `requirePolicy(name)`.** `test/routeAccess.test.ts` compares who may call each route with `test/fixtures/route-access.json`. If you change access on purpose, re-record it: `UPDATE_ROUTE_SNAPSHOT=1 npx vitest run test/routeAccess.test.ts`.
- **Never select full `Users` rows into responses;** use `lib/selects.ts`. As a backstop, JSON output drops any `password` field.

## Deploying (Vercel)

1. Root directory is `server/` (`vercel.json`). Set `DATABASE_URL`, `JWT_SECRET` and `CORS_ORIGINS`.
2. **First deploy of the redesign against an existing database:** mark the baseline migration as applied once, then deploy the rest:

   ```bash
   npx prisma migrate resolve --applied 20261201165115_baseline
   npx prisma migrate deploy
   ```

   A database older than the baseline may also lack three of its columns. Add them first:

   ```sql
   ALTER TABLE "Products" ADD COLUMN IF NOT EXISTS "retailPrice" INTEGER;
   ALTER TABLE "Sales" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT, ADD COLUMN IF NOT EXISTS "note" TEXT;
   ```

3. Seed only empty databases. `npm run seed` deletes everything first, including user accounts, and its logins are public, so never run it on a live database.
4. **Demo data:** `prisma/demo-data.sql` fills a demo site with about 90 days of invented trading. It replaces the shop's records but keeps user accounts, and refuses to run on a database that looks like a real shop.
