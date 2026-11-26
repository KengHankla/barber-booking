-- Custom migration (T1.3): extensions + application role. See docs/schema.md section 5, ADR-0003.

-- btree_gist: appointments exclusion constraint (= on staff_id combined with && on tstzrange).
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- citext: case-insensitive email and slug.
CREATE EXTENSION IF NOT EXISTS citext;
--> statement-breakpoint
-- app_rw: the role the application connects as. Not a table owner, no BYPASSRLS, so RLS applies.
-- Roles are cluster-wide and survive `pnpm db:reset`, so create only when missing.
-- The password is deliberately NOT here: scripts/migrate.ts sets it from DATABASE_URL.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    CREATE ROLE app_rw LOGIN;
  END IF;
END
$$;
--> statement-breakpoint
-- Fail closed: refuse to continue if app_rw would bypass RLS (e.g. a pre-existing role).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'app_rw' AND (rolsuper OR rolbypassrls OR NOT rolcanlogin)
  ) THEN
    RAISE EXCEPTION 'role app_rw must be LOGIN, NOSUPERUSER and NOBYPASSRLS';
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_rw;
