import { user } from "@/db/schema/auth";
import { tradeExitProfitMode } from "@/db/schema/tracked-trades";
import { sql } from "drizzle-orm";
import {
    check,
    index,
    numeric,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from "drizzle-orm/pg-core";

export const paperOrderSide = pgEnum("paper_order_side", ["buy", "sell", "settlement"]);

export const paperTradeStatus = pgEnum("paper_trade_status", ["tracking", "closed"]);

/** Virtual cash. Every paper change locks this row first, so changes for one user never overlap. */
export const paperAccounts = pgTable(
    "paper_accounts",
    {
        userId: text("user_id")
            .primaryKey()
            .references(() => user.id, { onDelete: "cascade" }),
        startingBalance: numeric("starting_balance", { precision: 20, scale: 6 }).notNull(),
        cashBalance: numeric("cash_balance", { precision: 20, scale: 6 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        check("paper_accounts_balance_check", sql`${table.startingBalance} > 0 and ${table.cashBalance} >= 0`),
    ],
);

export const paperOrders = pgTable(
    "paper_orders",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        // Identifies one attempt, so a repeated submission cannot fill twice.
        requestId: text("request_id").notNull(),
        side: paperOrderSide("side").notNull(),
        conditionId: text("condition_id").notNull(),
        assetId: text("asset_id").notNull(),
        outcome: text("outcome").notNull(),
        shares: numeric("shares", { precision: 20, scale: 6 }).notNull(),
        averagePrice: numeric("average_price", { precision: 12, scale: 8 }).notNull(),
        // Trade value before fees.
        value: numeric("value", { precision: 20, scale: 6 }).notNull(),
        fee: numeric("fee", { precision: 20, scale: 6 }).notNull(),
        feeRate: numeric("fee_rate", { precision: 12, scale: 8 }).notNull(),
        feeExponent: numeric("fee_exponent", { precision: 8, scale: 4 }).notNull(),
        // Profit after entry and exit fees. Only set when shares leave the account.
        realizedProfit: numeric("realized_profit", { precision: 20, scale: 6 }),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex("paper_orders_user_request_idx").on(table.userId, table.requestId),
        index("paper_orders_user_created_idx").on(table.userId, table.createdAt),
        check("paper_orders_values_check", sql`${table.shares} > 0 and ${table.value} >= 0 and ${table.fee} >= 0`),
    ],
);

export const paperPositions = pgTable(
    "paper_positions",
    {
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        assetId: text("asset_id").notNull(),
        conditionId: text("condition_id").notNull(),
        outcome: text("outcome").notNull(),
        shares: numeric("shares", { precision: 20, scale: 6 }).notNull(),
        // What the remaining shares cost, including entry fees.
        cost: numeric("cost", { precision: 20, scale: 6 }).notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.userId, table.assetId], name: "paper_positions_user_asset_pk" }),
        index("paper_positions_condition_idx").on(table.conditionId),
        check("paper_positions_values_check", sql`${table.shares} > 0 and ${table.cost} >= 0`),
    ],
);

/** Kept apart from tracked_trades so a live bot can never mistake a paper trade for a real one. */
export const paperTrackedTrades = pgTable(
    "paper_tracked_trades",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        entryOrderId: uuid("entry_order_id")
            .notNull()
            .references(() => paperOrders.id, { onDelete: "cascade" }),
        conditionId: text("condition_id").notNull(),
        assetId: text("asset_id").notNull(),
        entryPricePerShare: numeric("entry_price_per_share", { precision: 12, scale: 8 }).notNull(),
        entryShares: numeric("entry_shares", { precision: 20, scale: 6 }).notNull(),
        exitProfitMode: tradeExitProfitMode("exit_profit_mode").notNull(),
        targetProfitPercent: numeric("target_profit_percent", { precision: 8, scale: 4 }),
        targetProfitPricePerShare: numeric("target_profit_price_per_share", { precision: 12, scale: 8 }),
        status: paperTradeStatus("status").default("tracking").notNull(),
        exitOrderId: uuid("exit_order_id").references(() => paperOrders.id, { onDelete: "cascade" }),
        closedAt: timestamp("closed_at"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (table) => [
        uniqueIndex("paper_tracked_trades_entry_order_idx").on(table.entryOrderId),
        index("paper_tracked_trades_user_status_idx").on(table.userId, table.status),
        check(
            "paper_tracked_trades_target_check",
            sql`(${table.exitProfitMode} = 'percentage' and ${table.targetProfitPercent} is not null and ${table.targetProfitPricePerShare} is null) or (${table.exitProfitMode} = 'price_per_share' and ${table.targetProfitPricePerShare} is not null and ${table.targetProfitPercent} is null)`,
        ),
        check(
            "paper_tracked_trades_status_check",
            sql`(${table.status} = 'tracking' and ${table.exitOrderId} is null and ${table.closedAt} is null) or (${table.status} = 'closed' and ${table.exitOrderId} is not null and ${table.closedAt} is not null)`,
        ),
    ],
);
