ALTER TABLE "users" ADD COLUMN "password_reset_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_reset_expires" timestamp with time zone;