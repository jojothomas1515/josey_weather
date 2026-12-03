CREATE TABLE "settings" (
	"user_id" text PRIMARY KEY,
	"explore" text DEFAULT 'temperature' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;