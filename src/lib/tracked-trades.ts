import "server-only";

import { eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { trackedTrades } from "@/db/schema/tracked-trades";

export type TrackedTradeRow = typeof trackedTrades.$inferSelect;

export async function getTrackedTradesForUser(userId: string): Promise<TrackedTradeRow[]> {
    return db.select().from(trackedTrades)
        .where(eq(trackedTrades.userId, userId))
        .orderBy(trackedTrades.createdAt);
}

