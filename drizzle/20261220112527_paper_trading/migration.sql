CREATE TYPE "bot_mode" AS ENUM('paper', 'live');--> statement-breakpoint
CREATE TYPE "paper_order_side" AS ENUM('buy', 'sell', 'settlement');--> statement-breakpoint
CREATE TYPE "paper_trade_status" AS ENUM('tracking', 'closed');--> statement-breakpoint
CREATE TABLE "paper_accounts" (
	"user_id" text PRIMARY KEY,
	"starting_balance" numeric(20,6) NOT NULL,
	"cash_balance" numeric(20,6) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "paper_accounts_balance_check" CHECK ("starting_balance" > 0 and "cash_balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "paper_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"request_id" text NOT NULL,
	"side" "paper_order_side" NOT NULL,
	"condition_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"outcome" text NOT NULL,
	"shares" numeric(20,6) NOT NULL,
	"average_price" numeric(12,8) NOT NULL,
	"value" numeric(20,6) NOT NULL,
	"fee" numeric(20,6) NOT NULL,
	"fee_rate" numeric(12,8) NOT NULL,
	"fee_exponent" numeric(8,4) NOT NULL,
	"realized_profit" numeric(20,6),
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "paper_orders_values_check" CHECK ("shares" > 0 and "value" >= 0 and "fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE "paper_positions" (
	"user_id" text,
	"asset_id" text,
	"condition_id" text NOT NULL,
	"outcome" text NOT NULL,
	"shares" numeric(20,6) NOT NULL,
	"cost" numeric(20,6) NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "paper_positions_user_asset_pk" PRIMARY KEY("user_id","asset_id"),
	CONSTRAINT "paper_positions_values_check" CHECK ("shares" > 0 and "cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "paper_tracked_trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"entry_order_id" uuid NOT NULL,
	"condition_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"entry_price_per_share" numeric(12,8) NOT NULL,
	"entry_shares" numeric(20,6) NOT NULL,
	"exit_profit_mode" "trade_exit_profit_mode" NOT NULL,
	"target_profit_percent" numeric(8,4),
	"target_profit_price_per_share" numeric(12,8),
	"status" "paper_trade_status" DEFAULT 'tracking'::"paper_trade_status" NOT NULL,
	"exit_order_id" uuid,
	"closed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "paper_tracked_trades_target_check" CHECK (("exit_profit_mode" = 'percentage' and "target_profit_percent" is not null and "target_profit_price_per_share" is null) or ("exit_profit_mode" = 'price_per_share' and "target_profit_price_per_share" is not null and "target_profit_percent" is null)),
	CONSTRAINT "paper_tracked_trades_status_check" CHECK (("status" = 'tracking' and "exit_order_id" is null and "closed_at" is null) or ("status" = 'closed' and "exit_order_id" is not null and "closed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "bot_runtime" ADD COLUMN "mode" "bot_mode" DEFAULT 'paper'::"bot_mode" NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "paper_orders_user_request_idx" ON "paper_orders" ("user_id","request_id");--> statement-breakpoint
CREATE INDEX "paper_orders_user_created_idx" ON "paper_orders" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "paper_positions_condition_idx" ON "paper_positions" ("condition_id");--> statement-breakpoint
CREATE UNIQUE INDEX "paper_tracked_trades_entry_order_idx" ON "paper_tracked_trades" ("entry_order_id");--> statement-breakpoint
CREATE INDEX "paper_tracked_trades_user_status_idx" ON "paper_tracked_trades" ("user_id","status");--> statement-breakpoint
ALTER TABLE "paper_accounts" ADD CONSTRAINT "paper_accounts_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paper_orders" ADD CONSTRAINT "paper_orders_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paper_positions" ADD CONSTRAINT "paper_positions_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paper_tracked_trades" ADD CONSTRAINT "paper_tracked_trades_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paper_tracked_trades" ADD CONSTRAINT "paper_tracked_trades_entry_order_id_paper_orders_id_fkey" FOREIGN KEY ("entry_order_id") REFERENCES "paper_orders"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paper_tracked_trades" ADD CONSTRAINT "paper_tracked_trades_exit_order_id_paper_orders_id_fkey" FOREIGN KEY ("exit_order_id") REFERENCES "paper_orders"("id") ON DELETE CASCADE;