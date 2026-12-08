ALTER TABLE "memberships" ADD COLUMN "icon" text;--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_event_icon_uq" ON "memberships" USING btree ("event_id","icon");
--> statement-breakpoint
UPDATE "memberships" m SET "icon" = (ARRAY['🦊','🐻','🦉','🐺','🦌','🐸','🦔','🐇','🦝','🐧','🐙','🦋','🐢','🦁','🐯','🐼','🐨','🦄','🐝','🦅','🐳','🦈','🦖','🐞'])[s.rn]
FROM (SELECT user_id, event_id, row_number() OVER (PARTITION BY event_id ORDER BY joined_at, user_id) AS rn FROM "memberships") s
WHERE m.user_id = s.user_id AND m.event_id = s.event_id AND s.rn <= 24;
