import { user } from "@/db/schema/auth";
import { sql } from "drizzle-orm";
import {
    check,
    index,
    numeric,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from "drizzle-orm/pg-core";

export const tradeExitProfitMode = pgEnum("trade_exit_profit_mode", [
    "price_per_share",
    "percentage",
]);

export const trackedTradeStatus = pgEnum("tracked_trade_status", [
    "tracking",
    "closing",
    "closed",
]);

export const trackedTrades = pgTable(
    "tracked_trades",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        // Polymarket CLOB order ID used by fetchOrder.
        orderId: text("order_id").notNull(),
        conditionId: text("condition_id").notNull(),
        // Outcome token ID used to sell the held position when the target is reached.
        assetId: text("asset_id").notNull(),
        entryPricePerShare: numeric("entry_price_per_share", { precision: 12, scale: 8 }).notNull(),
        entryShares: numeric("entry_shares", { precision: 20, scale: 8 }).notNull(),
        exitProfitMode: tradeExitProfitMode("exit_profit_mode").notNull(),
        targetProfitPercent: numeric("target_profit_percent", { precision: 8, scale: 4 }),
        targetProfitPricePerShare: numeric("target_profit_price_per_share", { precision: 12, scale: 8 }),
        status: trackedTradeStatus("status").default("tracking").notNull(),
        // Polymarket order ID returned by the SELL order that closes this position.
        exitOrderId: text("exit_order_id"),
        closedAt: timestamp("closed_at"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        uniqueIndex("tracked_trades_user_order_idx").on(table.userId, table.orderId),
        index("tracked_trades_condition_id_idx").on(table.conditionId),
        check(
            "tracked_trades_exit_profit_target_check",
            sql`(${table.exitProfitMode} = 'percentage' and ${table.targetProfitPercent} is not null and ${table.targetProfitPricePerShare} is null) or (${table.exitProfitMode} = 'price_per_share' and ${table.targetProfitPricePerShare} is not null and ${table.targetProfitPercent} is null)`,
        ),
        check("tracked_trades_entry_values_check", sql`${table.entryPricePerShare} > 0 and ${table.entryPricePerShare} <= 1 and ${table.entryShares} > 0`),
        check(
            "tracked_trades_status_check",
            sql`(${table.status} = 'tracking' and ${table.exitOrderId} is null and ${table.closedAt} is null) or (${table.status} = 'closing' and ${table.closedAt} is null) or (${table.status} = 'closed' and ${table.exitOrderId} is not null and ${table.closedAt} is not null)`,
        ),
    ],
);
