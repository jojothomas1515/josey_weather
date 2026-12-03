CREATE TABLE "polymarket_credentials" (
	"user_id" text PRIMARY KEY,
	"api_key" text NOT NULL,
	"secret" text NOT NULL,
	"passphrase" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "polymarket_credentials" ADD CONSTRAINT "polymarket_credentials_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;