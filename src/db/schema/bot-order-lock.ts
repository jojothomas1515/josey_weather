import { user } from "@/db/schema/auth";
import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const botOrderLocks = pgTable(
    "bot_order_locks",
    {
        userId: text("user_id")
            .primaryKey()
            .references(() => user.id, { onDelete: "cascade" }),
        ownerToken: text("owner_token").notNull(),
        leaseExpiresAt: timestamp("lease_expires_at").notNull(),
        heartbeatAt: timestamp("heartbeat_at").notNull(),
    },
    (table) => [
        check(
            "bot_order_locks_expiry_check",
            sql`${table.leaseExpiresAt} > ${table.heartbeatAt}`,
        ),
    ],
);
