import "server-only";

import { and, eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { trackedTrades } from "@/db/schema/tracked-trades";
import { buysToTrack } from "@/lib/position-buys";
import { takeProfitColumns, targetPriceForRule, type TakeProfitRule } from "@/lib/take-profit";
import type { PolyMarketSecure } from "@/services/polymarket-secure";

type PositionReader = Pick<PolyMarketSecure, "getCurrentPositionSize" | "listFilledBuys" | "listOpenOrders">;

export type TrackedTradeRow = typeof trackedTrades.$inferSelect;

export async function getTrackedTradesForUser(userId: string): Promise<TrackedTradeRow[]> {
    return db.select().from(trackedTrades)
        .where(eq(trackedTrades.userId, userId))
        .orderBy(trackedTrades.createdAt);
}

/** Sets a target on every buy in a real position that has none yet. Returns how many, or why none were set. */
export async function trackLivePosition(account: { privateKey: string; client: PositionReader }, input: {
    userId: string;
    assetId: string;
    conditionId: string;
    target: TakeProfitRule;
}): Promise<number | "not-held" | "still-open" | "no-buys" | "above-maximum"> {
    const { userId, assetId, conditionId, target } = input;
    const [held, buys, { orders }, existing] = await Promise.all([
        account.client.getCurrentPositionSize(account.privateKey, assetId, conditionId),
        account.client.listFilledBuys(account.privateKey, assetId, conditionId),
        account.client.listOpenOrders(account.privateKey),
        db.select({ orderId: trackedTrades.orderId, status: trackedTrades.status }).from(trackedTrades)
            .where(and(eq(trackedTrades.userId, userId), eq(trackedTrades.assetId, assetId))),
    ]);
    if (held <= 0) return "not-held";
    if (!buys.length) return "no-buys";

    const statuses = new Map(existing.map((trade) => [trade.orderId, trade.status]));
    const openOrders = new Set(orders.map((order) => order.id));
    const needed = buysToTrack(held, buys.map((order) => ({
        order, shares: order.filledShares, targetStatus: statuses.get(order.orderId),
    })));
    // A buy that is still filling would get a target for only part of its shares.
    const picked = needed.filter(({ buy }) => !openOrders.has(buy.order.orderId));
    if (!picked.length) return needed.length ? "still-open" : 0;
    if (picked.some(({ buy }) => targetPriceForRule(Number(buy.order.averagePrice), target) === null)) return "above-maximum";

    const inserted = await db.insert(trackedTrades).values(picked.map(({ buy: { order }, shares }) => ({
        userId,
        orderId: order.orderId,
        conditionId: order.conditionId,
        assetId: order.assetId,
        entryPricePerShare: order.averagePrice,
        entryShares: shares,
        ...takeProfitColumns(target),
    }))).onConflictDoNothing({
        target: [trackedTrades.userId, trackedTrades.orderId],
    }).returning({ id: trackedTrades.id });
    return inserted.length;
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

