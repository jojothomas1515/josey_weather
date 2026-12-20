import { user } from "@/db/schema/auth";
import { sql } from "drizzle-orm";
import { check, index, pgEnum, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const botDesiredState = pgEnum("bot_desired_state", ["running", "stopped"]);

export const botMode = pgEnum("bot_mode", ["paper", "live"]);

export const botRuntime = pgTable(
    "bot_runtime",
    {
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        botType: text("bot_type").notNull(),
        desiredState: botDesiredState("desired_state").default("stopped").notNull(),
        // Only changes while the bot is stopped and no worker holds its lease.
        mode: botMode("mode").default("paper").notNull(),
        leaseOwner: text("lease_owner"),
        leaseExpiresAt: timestamp("lease_expires_at"),
        heartbeatAt: timestamp("heartbeat_at"),
        lastError: text("last_error"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.userId, table.botType], name: "bot_runtime_user_bot_pk" }),
        index("bot_runtime_desired_lease_idx").on(table.desiredState, table.leaseExpiresAt),
        check(
            "bot_runtime_lease_pair_check",
            sql`(${table.leaseOwner} is null) = (${table.leaseExpiresAt} is null)`,
        ),
    ],
);
