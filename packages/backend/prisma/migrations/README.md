# Prisma migrations

This project uses Prisma migrations for schema changes. The 2026-05-16 commit
introduced the migration workflow; before that, schema lived in `src/config/init.ts`
as `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE IF NOT EXISTS` SQL run at boot.

## One-time baseline (production)

Production databases already have the schema applied via `init.ts`. Mark the
baseline migration as applied so Prisma doesn't try to re-run it:

```bash
DATABASE_URL=... npx prisma migrate resolve --applied 20260516000000_baseline
```

Run this once per environment (dev, staging, prod). It writes to
`_prisma_migrations` table only — no schema changes.

## One-time baseline (fresh dev DB)

For a brand-new dev DB with no tables yet:

```bash
DATABASE_URL=postgres://... npx prisma migrate deploy
```

This applies the baseline migration normally.

## Day-to-day workflow

When you change `prisma/schema.prisma`:

```bash
npx prisma migrate dev --name <descriptive_name>
```

This creates a new timestamped migration, applies it locally, and regenerates
the Prisma client.

For staging/prod:

```bash
DATABASE_URL=... npx prisma migrate deploy
```

## Bootstrap automatique au boot (`scripts/migrate-bootstrap.ts`)

Au démarrage, `migrate-bootstrap` tourne avant `prisma migrate deploy` :

- Base **fraîche** (pas de table `patients`) → ne fait rien, `migrate deploy`
  applique toutes les migrations.
- Base **existante** (init.ts a déjà construit le schéma) → marque comme
  appliquées **uniquement** les migrations jusqu'à `BASELINE_MIGRATION`
  (constante dans le script). Tout ce qui est **postérieur** à la baseline est
  laissé à `migrate deploy`, qui les joue réellement.

**Règle pour toute nouvelle migration (postérieure à la baseline) :** écrire la migration de façon **rejouable**
(`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`,
`DO $$ ... EXCEPTION WHEN duplicate_object`), pour qu'elle n'entre pas en
conflit sur une base dont l'ancien init.ts a déjà créé l'objet. Mettre à jour
`BASELINE_MIGRATION` n'est PAS nécessaire — au contraire, le laisser figé est
ce qui permet aux nouvelles migrations d'être réellement déployées.

## init.ts is seed-only (since 2026-12-29)

`src/config/init.ts` now only seeds data (admin/demo users, habilitations,
menu config, encounter types, starter + ICD-10 concepts, settings, services,
pavillons, reference lists, default facility + `facility_id` backfill). All
DDL it used to re-run on every boot moved into migrations; the last pieces
(audit WORM trigger, ms-precision `compute_audit_hash`, `audit_chain_meta`,
PHI columns as TEXT, ~49 lookup indexes) are in `20261229000000_init_ts_parity`.

Verified on a fresh PostgreSQL 17: migrations + seed-only init.ts produce the
same schema and the same 601 seed rows as migrations + the old init.ts, and
the parity migration is a no-op on an init.ts-managed database.

**Never add DDL to init.ts** — write a migration. Migrations must still be
re-runnable (guards above): existing databases were built by the old init.ts
and their objects may already exist under the same names.
