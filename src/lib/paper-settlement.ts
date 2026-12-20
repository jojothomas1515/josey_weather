import "server-only";

import { listOpenPaperMarkets, settlePaperPositions, type PaperDatabase } from "@/lib/paper-account";
import { getResolvedPayouts } from "@/lib/paper-market";
import type { PolyMarketPublic } from "@/services/polymarket";

/** Pays out every open paper position whose market has a final result. One failure does not stop the rest. */
export async function settleResolvedPaperPositions(
    database: PaperDatabase,
    markets: Pick<PolyMarketPublic, "getMarketsByConditionIds">,
): Promise<number> {
    const open = await listOpenPaperMarkets(database);
    if (!open.length) return 0;

    const payoutsByCondition = new Map<string, Map<string, string>>();
    for (const market of await markets.getMarketsByConditionIds(open.map((row) => row.conditionId))) {
        const payouts = getResolvedPayouts(market);
        if (market.conditionId && payouts) payoutsByCondition.set(market.conditionId, payouts);
    }

    let settled = 0;
    for (const { userId, conditionId } of open) {
        const payouts = payoutsByCondition.get(conditionId);
        if (!payouts) continue;
        try {
            settled += await settlePaperPositions(database, userId, conditionId, payouts);
        } catch {
            console.error("Could not settle a paper position; it will be retried.");
        }
    }
    return settled;
}
