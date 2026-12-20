import "server-only";

import { and, eq } from "drizzle-orm";
import { trackedTrades } from "@/db/schema/tracked-trades";
import db from "@/lib/drizzle";
import { buysStillHeld } from "@/lib/position-buys";
import type { PolyMarketSecure } from "@/services/polymarket-secure";

export type HeldBuys = {
    /** Every share of this outcome on the account, whichever order bought it. */
    total: number;
    /** A sale is under way or waiting for review, so the total may not be final. */
    saleUnfinished: boolean;
    /** Shares left from one buy order, or null if Polymarket did not return that order. */
    sharesLeft: (orderId: string) => number | null;
};

/**
 * Works out how much of each buy order is still held. Polymarket only keeps a total per outcome, so the
 * newest buys that add up to it are the ones still held.
 */
export async function readHeldBuys(account: {
    privateKey: string;
    client: Pick<PolyMarketSecure, "getCurrentPositionSize" | "listFilledBuys">;
}, { userId, assetId, conditionId }: { userId: string; assetId: string; conditionId: string }): Promise<HeldBuys> {
    const [total, buys, targets] = await Promise.all([
        account.client.getCurrentPositionSize(account.privateKey, assetId, conditionId),
        account.client.listFilledBuys(account.privateKey, assetId, conditionId),
        db.select({ orderId: trackedTrades.orderId, status: trackedTrades.status }).from(trackedTrades)
            .where(and(eq(trackedTrades.userId, userId), eq(trackedTrades.assetId, assetId))),
    ]);
    const statuses = new Map(targets.map((target) => [target.orderId, target.status]));
    const known = new Set(buys.map((buy) => buy.orderId));
    const held = new Map(buysStillHeld(total, buys.map((buy) => ({
        orderId: buy.orderId, shares: buy.filledShares, targetStatus: statuses.get(buy.orderId),
    }))).map(({ buy, shares }) => [buy.orderId, Math.min(Number(shares), total)]));

    return {
        total,
        saleUnfinished: targets.some((target) => target.status === "closing"),
        sharesLeft: (orderId) => known.has(orderId) ? held.get(orderId) ?? 0 : null,
    };
}
