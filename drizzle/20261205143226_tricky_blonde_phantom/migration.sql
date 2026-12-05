CREATE TYPE "bot_desired_state" AS ENUM('running', 'stopped');--> statement-breakpoint
CREATE TYPE "tracked_trade_status" AS ENUM('tracking', 'closing', 'closed');--> statement-breakpoint
CREATE TYPE "trade_exit_profit_mode" AS ENUM('price_per_share', 'percentage');--> statement-breakpoint
CREATE TABLE "bot_order_locks" (
	"user_id" text PRIMARY KEY,
	"owner_token" text NOT NULL,
	"lease_expires_at" timestamp NOT NULL,
	"heartbeat_at" timestamp NOT NULL,
	CONSTRAINT "bot_order_locks_expiry_check" CHECK ("lease_expires_at" > "heartbeat_at")
);
--> statement-breakpoint
CREATE TABLE "bot_runtime" (
	"user_id" text,
	"bot_type" text,
	"desired_state" "bot_desired_state" DEFAULT 'stopped'::"bot_desired_state" NOT NULL,
	"lease_owner" text,
	"lease_expires_at" timestamp,
	"heartbeat_at" timestamp,
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "bot_runtime_user_bot_pk" PRIMARY KEY("user_id","bot_type"),
	CONSTRAINT "bot_runtime_lease_pair_check" CHECK (("lease_owner" is null) = ("lease_expires_at" is null))
);
--> statement-breakpoint
CREATE TABLE "tracked_trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"order_id" text NOT NULL,
	"condition_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"entry_price_per_share" numeric(12,8) NOT NULL,
	"entry_shares" numeric(20,8) NOT NULL,
	"exit_profit_mode" "trade_exit_profit_mode" NOT NULL,
	"target_profit_percent" numeric(8,4),
	"target_profit_price_per_share" numeric(12,8),
	"status" "tracked_trade_status" DEFAULT 'tracking'::"tracked_trade_status" NOT NULL,
	"exit_order_id" text,
	"closed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tracked_trades_exit_profit_target_check" CHECK (("exit_profit_mode" = 'percentage' and "target_profit_percent" is not null and "target_profit_price_per_share" is null) or ("exit_profit_mode" = 'price_per_share' and "target_profit_price_per_share" is not null and "target_profit_percent" is null)),
	CONSTRAINT "tracked_trades_entry_values_check" CHECK ("entry_price_per_share" > 0 and "entry_price_per_share" <= 1 and "entry_shares" > 0),
	CONSTRAINT "tracked_trades_status_check" CHECK (("status" = 'tracking' and "exit_order_id" is null and "closed_at" is null) or ("status" = 'closing' and "closed_at" is null) or ("status" = 'closed' and "exit_order_id" is not null and "closed_at" is not null))
);
--> statement-breakpoint
CREATE INDEX "bot_runtime_desired_lease_idx" ON "bot_runtime" ("desired_state","lease_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tracked_trades_user_order_idx" ON "tracked_trades" ("user_id","order_id");--> statement-breakpoint
CREATE INDEX "tracked_trades_condition_id_idx" ON "tracked_trades" ("condition_id");--> statement-breakpoint
ALTER TABLE "bot_order_locks" ADD CONSTRAINT "bot_order_locks_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "bot_runtime" ADD CONSTRAINT "bot_runtime_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tracked_trades" ADD CONSTRAINT "tracked_trades_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;