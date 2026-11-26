-- Custom migration (T1.4): constraints Drizzle cannot express, RLS policies and grants for M1.
-- See docs/schema.md sections 3 and 5, docs/architecture.md section 5, ADR-0003.
--
-- Rules for every later migration that adds a table with tenant_id:
--   SELECT enable_tenant_rls('<table>');  + explicit GRANT ... TO app_rw
-- The guard test (tests/integration/tenant-isolation.test.ts) fails CI if a tenant table has
-- no RLS or no policy.

-- staff.user_id -> membership of the SAME tenant. MATCH SIMPLE (default): rows with
-- user_id NULL (provider without a login) are not checked. Deleting the membership sets only
-- user_id to NULL (PG15+ column list), keeping the provider and its appointment history.
ALTER TABLE "staff" ADD CONSTRAINT "staff_tenant_id_user_id_memberships_fk"
  FOREIGN KEY ("tenant_id", "user_id")
  REFERENCES "memberships" ("tenant_id", "user_id")
  ON DELETE SET NULL ("user_id");
--> statement-breakpoint

-- Rate limit counters: losing them on crash is fine, skip WAL. SYS only: no grant to app_rw.
ALTER TABLE "rate_limits" SET UNLOGGED;
--> statement-breakpoint

-- Helper: enable RLS + the standard tenant_isolation policy on a table that has tenant_id.
-- Policy compares to app.tenant_id set by withTenant via set_config(..., true) (transaction
-- local). Unset or empty setting -> NULL -> no row matches (fail closed).
CREATE OR REPLACE FUNCTION enable_tenant_rls(tbl regclass) RETURNS void
LANGUAGE plpgsql AS $fn$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', tbl);
  EXECUTE format(
    $p$CREATE POLICY tenant_isolation ON %s
         USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
         WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)$p$,
    tbl);
END
$fn$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION enable_tenant_rls(regclass) FROM PUBLIC;
--> statement-breakpoint

-- tenants: a tenant sees and edits only its own row. Creating a tenant (signup) has no tenant
-- context yet and goes through the system client, so app_rw gets no INSERT/DELETE.
-- app_rw may update only the settings the Owner edits (US-09); slug/currency are not editable.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "tenants"
  USING      (id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, UPDATE (name, timezone, updated_at) ON "tenants" TO app_rw;
--> statement-breakpoint

-- users: no tenant_id. app_rw reads only safe columns of members of the current tenant.
-- password_hash is not granted: selecting it fails with 42501 (insufficient_privilege).
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY users_member_read ON "users" FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM "memberships" m
    WHERE m.user_id = "users".id
      AND m.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
  ));
--> statement-breakpoint
GRANT SELECT (id, email, name) ON "users" TO app_rw;
--> statement-breakpoint

-- Tenant-owned tables.
SELECT enable_tenant_rls('memberships');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "memberships" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('invitations');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "invitations" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('staff');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff" TO app_rw;
