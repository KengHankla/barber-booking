-- Custom migration (T2.1): constraints Drizzle cannot express, RLS and grants for the catalog
-- and schedule tables of M2. See docs/schema.md sections 3 and 5, ADR-0003, ADR-0004.
-- Composite FKs (tenant_id, x_id) are in the generated migration 0003.

-- Weekly ranges must not overlap per provider and weekday. '[)' ranges: 09:00-12:00 and
-- 12:00-13:00 touch but do not overlap. Needs btree_gist (migration 0000) for "=" on uuid/int.
ALTER TABLE "working_hours" ADD CONSTRAINT "working_hours_no_overlap"
  EXCLUDE USING gist (
    "staff_id" WITH =,
    "weekday" WITH =,
    int4range("start_minute", "end_minute", '[)') WITH &&
  );
--> statement-breakpoint
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_no_overlap"
  EXCLUDE USING gist (
    "staff_id" WITH =,
    "weekday" WITH =,
    int4range("start_minute", "end_minute", '[)') WITH &&
  );
--> statement-breakpoint

-- Tenant-owned tables: standard policy (helper from migration 0002) + explicit grants.
SELECT enable_tenant_rls('services');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "services" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('staff_services');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_services" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('working_hours');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "working_hours" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('staff_breaks');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_breaks" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('time_off');
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "time_off" TO app_rw;
