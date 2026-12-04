import { user } from "@/db/schema/auth";
import { pgTable, text } from "drizzle-orm/pg-core";

export const polymarketCredentials = pgTable("polymarket_credentials", {
    userId: text("user_id")
        .primaryKey()
        .references(() => user.id, { onDelete: "cascade" }),
    apiKey: text("api_key").notNull(),
    secret: text("secret").notNull(),
    passphrase: text("passphrase").notNull(),
    privateKey: text("private_key"),
});
