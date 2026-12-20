import "server-only";

import { and, eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { trackedTrades } from "@/db/schema/tracked-trades";

export type TrackedTradeRow = typeof trackedTrades.$inferSelect;

export async function getTrackedTradesForUser(userId: string): Promise<TrackedTradeRow[]> {
    return db.select().from(trackedTrades)
        .where(eq(trackedTrades.userId, userId))
        .orderBy(trackedTrades.createdAt);
}

/** Removes a target without selling. Returns false if a sale has started, or it was already sold or removed. */
export async function stopTrackingTrade(userId: string, tradeId: string): Promise<boolean> {
    const removed = await db.delete(trackedTrades).where(and(
        eq(trackedTrades.id, tradeId),
        eq(trackedTrades.userId, userId),
        // The bot claims a target by changing this status, so one being sold is never removed.
        eq(trackedTrades.status, "tracking"),
    )).returning({ id: trackedTrades.id });
    return removed.length > 0;
}

