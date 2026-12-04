-- Custom migration (T3.1): booking records, overlap protection, tenant RLS and append-only events.
-- See docs/schema.md sections 2, 4 and 5; ADR-0002 and ADR-0003.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
CREATE TABLE "appointments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id"),
  "reference_code" text NOT NULL,
  "service_id" uuid NOT NULL,
  "staff_id" uuid NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "status" text NOT NULL,
  "hold_expires_at" timestamptz,
  "service_name" text NOT NULL,
  "duration_minutes" integer NOT NULL,
  "price_minor" integer NOT NULL,
  "deposit_minor" integer NOT NULL,
  "currency" char(3) NOT NULL,
  "customer_name" text NOT NULL,
  "customer_email" citext,
  "customer_phone" text,
  "customer_timezone" text,
  "source" text NOT NULL,
  "created_by" uuid REFERENCES "users"("id"),
  "link_version" integer DEFAULT 0 NOT NULL,
  "idempotency_key" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "appointments_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "appointments_tenant_reference_code_key" UNIQUE ("tenant_id", "reference_code"),
  CONSTRAINT "appointments_ends_after_starts_check" CHECK ("ends_at" > "starts_at"),
  CONSTRAINT "appointments_pending_hold_check" CHECK ("status" <> 'pending_payment' OR "hold_expires_at" IS NOT NULL),
  CONSTRAINT "appointments_online_email_check" CHECK ("source" <> 'online' OR "customer_email" IS NOT NULL),
  CONSTRAINT "appointments_manual_phone_check" CHECK ("source" <> 'manual' OR "customer_phone" IS NOT NULL),
  CONSTRAINT "appointments_manual_status_check" CHECK ("source" <> 'manual' OR "status" <> 'pending_payment'),
  CONSTRAINT "appointments_source_check" CHECK ("source" IN ('online', 'manual')),
  CONSTRAINT "appointments_status_check" CHECK ("status" IN ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')),
  CONSTRAINT "appointments_staff_fk" FOREIGN KEY ("tenant_id", "staff_id") REFERENCES "staff"("tenant_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "appointments_service_fk" FOREIGN KEY ("tenant_id", "service_id") REFERENCES "services"("tenant_id", "id") ON DELETE RESTRICT
);
--> statement-breakpoint
-- Only active bookings and holds occupy a slot, matching availability/slots.ts. Completed
-- appointments may finish early and no-shows may be replaced by walk-ins. Half-open ranges permit
-- back-to-back appointments.
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "staff_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("status" IN ('pending_payment', 'confirmed'));
--> statement-breakpoint
CREATE UNIQUE INDEX "appointments_tenant_idempotency_key" ON "appointments" ("tenant_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "appointments_tenant_starts_at_idx" ON "appointments" ("tenant_id", "starts_at");
--> statement-breakpoint
CREATE INDEX "appointments_tenant_staff_starts_at_idx" ON "appointments" ("tenant_id", "staff_id", "starts_at");
--> statement-breakpoint
CREATE INDEX "appointments_hold_expires_at_idx" ON "appointments" ("hold_expires_at") WHERE "status" = 'pending_payment';
--> statement-breakpoint
CREATE TABLE "appointment_status_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id"),
  "appointment_id" uuid NOT NULL,
  "from_status" text,
  "to_status" text NOT NULL,
  "actor_type" text NOT NULL,
  "actor_user_id" uuid REFERENCES "users"("id"),
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "appointment_status_events_tenant_appointment_fk" FOREIGN KEY ("tenant_id", "appointment_id") REFERENCES "appointments"("tenant_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "appointment_status_events_from_status_check" CHECK ("from_status" IS NULL OR "from_status" IN ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')),
  CONSTRAINT "appointment_status_events_to_status_check" CHECK ("to_status" IN ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')),
  CONSTRAINT "appointment_status_events_actor_type_check" CHECK ("actor_type" IN ('customer', 'user', 'system'))
);
--> statement-breakpoint
CREATE INDEX "appointment_status_events_appointment_created_idx" ON "appointment_status_events" ("appointment_id", "created_at");
--> statement-breakpoint
SELECT enable_tenant_rls('appointments');
--> statement-breakpoint
ALTER TABLE "appointments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "appointments" TO app_rw;
--> statement-breakpoint
SELECT enable_tenant_rls('appointment_status_events');
--> statement-breakpoint
ALTER TABLE "appointment_status_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON "appointment_status_events" TO app_rw;
