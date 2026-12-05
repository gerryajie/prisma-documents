ALTER TABLE "sessions" ADD COLUMN "sso_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "pcn_tenant_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pcn_account_id" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_pcn_tenant_id_unique" UNIQUE("pcn_tenant_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_pcn_account_id_unique" UNIQUE("pcn_account_id");