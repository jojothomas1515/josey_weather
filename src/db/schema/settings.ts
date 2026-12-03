import { user } from "@/db/schema/auth";
import { pgTable, text } from "drizzle-orm/pg-core";

export const settings = pgTable("settings", {
    userId: text("user_id")
        .primaryKey()
        .references(() => user.id, { onDelete: "cascade" }),
    explore: text("explore").notNull().default("temperature"),
});
