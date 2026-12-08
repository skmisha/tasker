ALTER TABLE "activity" ADD COLUMN "notified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "telegram_chat_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "telegram_link_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "telegram_link_expires" timestamp with time zone;--> statement-breakpoint
UPDATE "activity" SET "notified" = true;
