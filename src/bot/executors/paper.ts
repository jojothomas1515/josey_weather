import "server-only";

import type { CloseOutcome, TradeExecutor, WatchedTrade } from "@/bot/executors/types";
import { report } from "@/bot/report";
import db from "@/lib/drizzle";
import { closePaperTrade, listTrackingPaperTrades } from "@/lib/paper-account";
import { resolveFeeTerms } from "@/lib/paper-fill";
import { targetPriceForTrade } from "@/lib/take-profit";
import publicClient from "@/services/polymarket";

/** Sells paper positions against the real order book. It has no access to a Polymarket account. */
export function createPaperExecutor(userId: string): TradeExecutor {
    const listTracking = async (): Promise<WatchedTrade[]> => {
        const rows = await listTrackingPaperTrades(db, userId);
        return rows.map((row) => ({
            id: row.id,
            assetId: row.assetId,
            conditionId: row.conditionId,
            entryShares: row.entryShares,
            createdAt: row.createdAt,
            targetPrice: targetPriceForTrade(row),
        }));
    };

    const close = async (trade: WatchedTrade, minimumPrice: number, signal: AbortSignal): Promise<CloseOutcome> => {
        try {
            const [book, [market]] = await Promise.all([
                publicClient.getOrderBook(trade.assetId),
                publicClient.getMarketsByConditionIds([trade.conditionId]),
            ]);
            const fees = market ? resolveFeeTerms(market.trading) : null;
            if (!fees) {
                report("warn", "Paper sell skipped because this market's fees are unknown; it will be retried.", trade.id);
                return "retry";
            }
            if (signal.aborted) return "retry";

            const result = await closePaperTrade(db, { userId, tradeId: trade.id, minimumPrice, bids: book.bids, fees });
            if (result === "closed") {
                report("info", "Paper trade closed at its take-profit target.", trade.id);
                return "done";
            }
            if (result === "gone") return "done";
            report("warn", result === "empty"
                ? "Paper trade reached its target but has no shares left; leaving it active."
                : "Paper sell did not fill; it will be retried on a later price update.", trade.id);
            return "retry";
        } catch {
            // The sell is one transaction, so a failure leaves the trade open and safe to retry.
            report("error", "Could not complete a paper sell; it will be retried.", trade.id);
            return "retry";
        }
    };

    return { reconcile: async () => [], listTracking, close };
}
