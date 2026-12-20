import "server-only";

import { and, eq } from "drizzle-orm";
import type { CloseOutcome, TradeExecutor, WatchedTrade } from "@/bot/executors/types";
import { withUserOrderLock } from "@/bot/order-lock";
import { report } from "@/bot/report";
import { trackedTrades } from "@/db/schema/tracked-trades";
import db from "@/lib/drizzle";
import { roundUpToPriceStep } from "@/lib/limit-order";
import { readHeldBuys } from "@/lib/live-targets";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { targetPriceForTrade } from "@/lib/take-profit";
import { stopTrackingTrade } from "@/lib/tracked-trades";
import publicClient from "@/services/polymarket";
import { wasOrderNeverSent } from "@/services/polymarket-secure";

/** Polymarket's position total can lag after a buy, so one check is not enough to remove a target. */
const CHECKS_BEFORE_REMOVAL = 3;

/** Sells real positions through the user's Polymarket account. */
export async function createLiveExecutor(userId: string): Promise<TradeExecutor> {
    const account = await getPolymarketClientForUser(userId);
    if (account.status !== "ready") {
        throw new Error(account.status === "not-configured"
            ? "This user has not connected Polymarket credentials."
            : "This user needs to add a Polymarket signing key before starting the bot.");
    }
    await account.client.connect(account.privateKey);

    const releaseClaim = async (tradeId: string) => {
        await db.update(trackedTrades)
            .set({ status: "tracking" })
            .where(and(
                eq(trackedTrades.id, tradeId),
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.status, "closing"),
            ));
    };

    const close = async (trade: WatchedTrade, targetPrice: number, signal: AbortSignal): Promise<CloseOutcome> => {
        // Polymarket refuses prices between two steps. Rounding up never sells below the target.
        let minimumPrice: number | null;
        try {
            const { tickSize } = await publicClient.getOrderBook(trade.assetId);
            minimumPrice = roundUpToPriceStep(targetPrice, Number(tickSize));
        } catch {
            report("warn", "Could not read this market's price step; the sell will be retried.", trade.id);
            return "retry";
        }
        if (minimumPrice === null) {
            report("warn", "This market has no valid price at or above the target; leaving the trade active.", trade.id);
            return "retry";
        }

        const [claimed] = await db.update(trackedTrades)
            .set({ status: "closing" })
            .where(and(
                eq(trackedTrades.id, trade.id),
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.status, "tracking"),
            ))
            .returning();
        if (!claimed) return "retry";

        let sellSubmissionStarted = false;
        let sellMatched = false;
        try {
            const result = await withUserOrderLock(userId, signal, async (lockSignal) => {
                // Only what is left of this buy: shares bought later are not this target's to sell.
                const held = await readHeldBuys(account, { userId, assetId: trade.assetId, conditionId: trade.conditionId });
                if (held.total <= 0) return { kind: "empty" as const };
                const sharesLeft = held.sharesLeft(claimed.orderId);
                if (sharesLeft === null) return { kind: "unknown-buy" as const };
                const sellShares = Math.min(Number(trade.entryShares), sharesLeft);
                if (!Number.isFinite(sellShares) || sellShares <= 0) return { kind: "sold-elsewhere" as const };
                if (lockSignal.aborted) throw new Error("Order lock was lost before submitting the sell.");

                sellSubmissionStarted = true;
                const response = await account.client.placeMarketSellOrder(
                    account.privateKey,
                    trade.assetId,
                    sellShares,
                    minimumPrice,
                );
                if (!response.ok || response.status !== "matched") {
                    return { kind: "not-filled" as const, response };
                }

                sellMatched = true;
                const recordedOrder = await db.update(trackedTrades)
                    .set({ exitOrderId: response.orderId })
                    .where(and(
                        eq(trackedTrades.id, trade.id),
                        eq(trackedTrades.userId, userId),
                        eq(trackedTrades.status, "closing"),
                    ))
                    .returning({ id: trackedTrades.id });
                if (!recordedOrder.length) {
                    return { kind: "reconcile" as const };
                }

                const closed = await db.update(trackedTrades)
                    .set({ status: "closed", closedAt: new Date() })
                    .where(and(
                        eq(trackedTrades.id, trade.id),
                        eq(trackedTrades.userId, userId),
                        eq(trackedTrades.status, "closing"),
                        eq(trackedTrades.exitOrderId, response.orderId),
                    ))
                    .returning({ id: trackedTrades.id });
                return closed.length
                    ? { kind: "closed" as const }
                    : { kind: "reconcile" as const };
            });

            if (result.kind === "empty") {
                await releaseClaim(trade.id);
                report("warn", "Tracked trade reached its target but no current shares were found; leaving it active.", trade.id);
                return "retry";
            }
            if (result.kind === "unknown-buy" || result.kind === "sold-elsewhere") {
                await releaseClaim(trade.id);
                report("warn", result.kind === "unknown-buy"
                    ? "Polymarket did not return this trade's buy order, so nothing was sold; it will be retried."
                    : "This trade's shares are no longer held, so newer shares were left alone.", trade.id);
                return "retry";
            }
            if (result.kind === "not-filled") {
                await releaseClaim(trade.id).catch(() => undefined);
                report("warn", result.response.ok
                    ? "Take-profit sell did not fill; it will be retried on a later price update."
                    : `Take-profit sell was rejected (${result.response.code}); it will be retried.`, trade.id);
                return "retry";
            }
            if (result.kind === "reconcile") {
                report("error", "Sell filled but its database status needs reconciliation; the trade remains claimed.", trade.id);
                return "done";
            }
            report("info", "Tracked trade closed after its take-profit order filled.", trade.id);
            return "done";
        } catch (error) {
            if (sellSubmissionStarted && !sellMatched && wasOrderNeverSent(error)) {
                await releaseClaim(trade.id).catch(() => undefined);
                report("error", "Take-profit sell was refused before it was sent; it will be retried.", trade.id);
                return "retry";
            }
            if (sellSubmissionStarted) {
                report("error", sellMatched
                    ? "Sell filled but persistence failed; the trade remains claimed for reconciliation."
                    : "Sell outcome is uncertain; the trade remains claimed for manual reconciliation.", trade.id);
                return "blocked";
            }
            await releaseClaim(trade.id).catch(() => undefined);
            report("error", "Could not prepare the tracked-trade close; it remains eligible for retry.", trade.id);
            return "retry";
        }
    };

    const reconcile = async (): Promise<string[]> => {
        const uncertainAssets: string[] = [];
        const closingTrades = await db.select().from(trackedTrades).where(and(
            eq(trackedTrades.userId, userId),
            eq(trackedTrades.status, "closing"),
        ));

        for (const trade of closingTrades) {
            if (!trade.exitOrderId) {
                uncertainAssets.push(trade.assetId);
                report("error", "A prior sell has no saved order ID; the trade needs manual reconciliation.", trade.id);
                continue;
            }

            try {
                const order = await account.client.fetchOrder(account.privateKey, trade.exitOrderId);
                const sizeMatched = Number(order.sizeMatched);
                const originalSize = Number(order.originalSize);
                const isExpectedSell = order.assetId === trade.assetId && order.side.toUpperCase() === "SELL";
                if (isExpectedSell && Number.isFinite(sizeMatched) && sizeMatched >= originalSize && originalSize > 0) {
                    await db.update(trackedTrades)
                        .set({ status: "closed", closedAt: new Date() })
                        .where(and(
                            eq(trackedTrades.id, trade.id),
                            eq(trackedTrades.userId, userId),
                            eq(trackedTrades.status, "closing"),
                            eq(trackedTrades.exitOrderId, trade.exitOrderId),
                        ));
                } else {
                    uncertainAssets.push(trade.assetId);
                    report("error", "A prior sell could not be verified; the trade remains claimed for review.", trade.id);
                }
            } catch {
                uncertainAssets.push(trade.assetId);
                report("error", "Could not verify a prior sell; the trade remains claimed for review.", trade.id);
            }
        }
        return uncertainAssets;
    };

    // How many checks in a row have found each target out of date.
    let outdatedChecks = new Map<string, number>();

    const removeOutdated = async (): Promise<void> => {
        const previous = outdatedChecks;
        // Starting empty means any check that fails below also resets its count.
        outdatedChecks = new Map();
        const rows = await db.select().from(trackedTrades).where(and(
            eq(trackedTrades.userId, userId),
            eq(trackedTrades.status, "tracking"),
        ));
        if (!rows.length) return;
        const markets = await publicClient.getMarketsByConditionIds(rows.map((row) => row.conditionId));
        const ended = new Set<string | null | undefined>(markets.filter((market) => market.state.closed).map((market) => market.conditionId));

        for (const assetId of new Set(rows.map((row) => row.assetId))) {
            const targets = rows.filter((row) => row.assetId === assetId);
            const { conditionId } = targets[0];
            try {
                const held = ended.has(conditionId) ? null : await readHeldBuys(account, { userId, assetId, conditionId });
                if (held?.saleUnfinished) continue;
                for (const target of targets) {
                    if (held && held.sharesLeft(target.orderId) !== 0) continue;
                    const checks = (previous.get(target.id) ?? 0) + 1;
                    if (checks < CHECKS_BEFORE_REMOVAL) {
                        outdatedChecks.set(target.id, checks);
                    } else if (await stopTrackingTrade(userId, target.id)) {
                        report("info", held
                            ? "Removed a target because its shares are no longer held."
                            : "Removed a target because its market has ended.", target.id);
                    }
                }
            } catch {
                report("warn", "Could not check whether a target's shares are still held; nothing was removed.");
            }
        }
    };

    const listTracking = async (): Promise<WatchedTrade[]> => {
        const rows = await db.select().from(trackedTrades).where(and(
            eq(trackedTrades.userId, userId),
            eq(trackedTrades.status, "tracking"),
        ));
        return rows.map((row) => ({
            id: row.id,
            assetId: row.assetId,
            conditionId: row.conditionId,
            entryShares: row.entryShares,
            createdAt: row.createdAt,
            targetPrice: targetPriceForTrade(row),
        }));
    };

    return { reconcile, listTracking, close, removeOutdated };
}
