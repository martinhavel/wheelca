# Migrations

Files here are applied at backend startup by `src/db/migrate.js`. Each `*.sql` file runs once, in alphabetical order, inside its own transaction. Recorded in `_migrations` table.

## Naming

`NNN-short-description.sql`, NNN zero-padded:

- `004-add-foo-index.sql`
- `005-rename-bar-column.sql`

Pick the next free number — gaps are fine if a branch ends up dropping its migration before merge.

## Boot vs runtime split

- **Fresh volume bootstrap** — `init.sql`, `002-auth.sql`, `003-ratings-unique.sql` ship via `docker-entrypoint-initdb.d` and only run on the first ever container start.
- **Incremental migrations** — go here. They run on every backend start and skip whatever is already in `_migrations`.

## Idempotency

Migrations should be writable to apply on top of an existing schema (`CREATE INDEX IF NOT EXISTS`, `ALTER TABLE … IF NOT EXISTS`, etc.). If a migration deliberately can't be made idempotent, document the precondition.

## Backfilling baselines

If you spot that a previously hand-applied SQL file was never recorded, you can prime the table:

```sql
INSERT INTO _migrations (filename) VALUES ('init.sql'), ('002-auth.sql') ON CONFLICT DO NOTHING;
```

(But for this codebase those three baseline files don't go through this runner anyway.)
