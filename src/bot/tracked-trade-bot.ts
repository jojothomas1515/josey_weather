import "server-only";

import { and, eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { trackedTrades } from "@/db/schema/tracked-trades";
import { withUserOrderLock } from "@/bot/order-lock";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import publicClient from "@/services/polymarket";

const REFRESH_INTERVAL_MS = 15_000;
const RECONNECT_INTERVAL_MS = 5_000;

type TrackedTrade = typeof trackedTrades.$inferSelect;
type MarketSubscription = Awaited<ReturnType<typeof publicClient.client.subscribe>>;

export type TrackedTradeBotHandle = {
    userId: string;
    stop: () => Promise<void>;
};

const runningBots = new Map<string, TrackedTradeBotHandle>();
const startingBots = new Map<string, Promise<TrackedTradeBotHandle>>();

function report(level: "info" | "warn" | "error", message: string, tradeId?: string) {
    const details = tradeId ? { tradeId } : undefined;
    if (details) console[level](message, details);
    else console[level](message);
}

export function getTakeProfitTarget(
    entryPrice: number,
    mode: "percentage" | "price_per_share",
    targetProfitPercent: number | null,
    targetProfitPricePerShare: number | null,
): number | null {
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) return null;
    if (mode === "percentage" && (targetProfitPercent === null || !Number.isFinite(targetProfitPercent))) return null;
    if (mode === "price_per_share" && (targetProfitPricePerShare === null || !Number.isFinite(targetProfitPricePerShare))) return null;
    const target = mode === "percentage"
        ? entryPrice * (1 + (targetProfitPercent ?? Number.NaN) / 100)
        : targetProfitPricePerShare ?? Number.NaN;

    return Number.isFinite(target) && target > 0 && target <= 1 ? target : null;
}

function targetPriceForTrade(trade: TrackedTrade): number | null {
    return getTakeProfitTarget(
        Number(trade.entryPricePerShare),
        trade.exitProfitMode,
        trade.targetProfitPercent == null ? null : Number(trade.targetProfitPercent),
        trade.targetProfitPricePerShare == null ? null : Number(trade.targetProfitPricePerShare),
    );
}

function bestBidFromBook(bids: Array<{ price: string }>): number | null {
    const prices = bids.map(({ price }) => Number(price)).filter((price) => Number.isFinite(price) && price > 0);
    return prices.length ? Math.max(...prices) : null;
}

/**
 * Starts a server-side watcher for one user's tracked Polymarket trades.
 * This function is intentionally not wired to a route or server startup.
 */
export async function startTrackedTradeBot(userId: string): Promise<TrackedTradeBotHandle> {
    if (!userId.trim()) throw new Error("A user ID is required to start the tracked-trade bot.");

    const existingBot = runningBots.get(userId);
    if (existingBot) return existingBot;

    const existingStart = startingBots.get(userId);
    if (existingStart) return existingStart;

    const startPromise = createTrackedTradeBot(userId);
    startingBots.set(userId, startPromise);
    try {
        return await startPromise;
    } finally {
        if (startingBots.get(userId) === startPromise) startingBots.delete(userId);
    }
}

async function createTrackedTradeBot(userId: string): Promise<TrackedTradeBotHandle> {
    const account = await getPolymarketClientForUser(userId);
    if (account.status !== "ready") {
        throw new Error(account.status === "not-configured"
            ? "This user has not connected Polymarket credentials."
            : "This user needs to add a Polymarket signing key before starting the bot.");
    }

    await account.client.connect(account.privateKey);
    let stopped = false;
    let generation = 0;
    let subscription: MarketSubscription | undefined;
    let subscribedAssetIds: string[] = [];
    let refreshTimer: ReturnType<typeof setInterval> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshInProgress = false;
    const shutdownController = new AbortController();
    const trades = new Map<string, TrackedTrade>();
    const assetQueues = new Map<string, Promise<void>>();
    const uncertainAssets = new Set<string>();

    const stop = async () => {
        if (stopped) return;
        stopped = true;
        shutdownController.abort();
        generation += 1;
        if (refreshTimer) clearInterval(refreshTimer);
        if (reconnectTimer) clearTimeout(reconnectTimer);
        refreshTimer = undefined;
        reconnectTimer = undefined;
        const current = subscription;
        subscription = undefined;
        if (current) await current.close().catch(() => undefined);
        await Promise.allSettled([...assetQueues.values()]);
        if (runningBots.get(userId) === handle) runningBots.delete(userId);
    };

    const handle: TrackedTradeBotHandle = { userId, stop };

    const releaseClaim = async (tradeId: string) => {
        await db.update(trackedTrades)
            .set({ status: "tracking" })
            .where(and(
                eq(trackedTrades.id, tradeId),
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.status, "closing"),
            ));
    };

    const closeTrade = async (trade: TrackedTrade, minimumPrice: number): Promise<void> => {
        const [claimed] = await db.update(trackedTrades)
            .set({ status: "closing" })
            .where(and(
                eq(trackedTrades.id, trade.id),
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.status, "tracking"),
            ))
            .returning();
        if (!claimed) return;

        let sellSubmissionStarted = false;
        let sellMatched = false;
        try {
            const result = await withUserOrderLock(userId, shutdownController.signal, async (lockSignal) => {
                const currentShares = await account.client.getCurrentPositionSize(
                    account.privateKey, trade.assetId, trade.conditionId,
                );
                const entryShares = Number(trade.entryShares);
                const sellShares = Math.min(entryShares, currentShares);
                if (!Number.isFinite(sellShares) || sellShares <= 0) {
                    return { kind: "empty" as const };
                }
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
                trades.delete(trade.id);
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
                return;
            }
            if (result.kind === "not-filled") {
                await releaseClaim(trade.id).catch(() => undefined);
                report("warn", result.response.ok
                    ? "Take-profit sell did not fill; it will be retried on a later price update."
                    : `Take-profit sell was rejected (${result.response.code}); it will be retried.`, trade.id);
                return;
            }
            if (result.kind === "reconcile") {
                report("error", "Sell filled but its database status needs reconciliation; the trade remains claimed.", trade.id);
                return;
            }
            report("info", "Tracked trade closed after its take-profit order filled.", trade.id);
            return;
        } catch {
            if (sellSubmissionStarted) {
                uncertainAssets.add(trade.assetId);
                trades.delete(trade.id);
                report("error", sellMatched
                    ? "Sell filled but persistence failed; the trade remains claimed for reconciliation."
                    : "Sell outcome is uncertain; the trade remains claimed for manual reconciliation.", trade.id);
                return;
            }
            await releaseClaim(trade.id).catch(() => undefined);
            report("error", "Could not prepare the tracked-trade close; it remains eligible for retry.", trade.id);
            return;
        }
    };

    const queueBid = (assetId: string, bestBid: number | null) => {
        if (bestBid === null || !Number.isFinite(bestBid) || bestBid <= 0 || stopped || uncertainAssets.has(assetId)) return;
        const prior = assetQueues.get(assetId) ?? Promise.resolve();
        const queued = prior.then(async () => {
            const matchingTrades = [...trades.values()]
                .filter((trade) => trade.assetId === assetId && trade.status === "tracking")
                .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
            for (const trade of matchingTrades) {
                if (stopped) break;
                const target = targetPriceForTrade(trade);
                if (target !== null && bestBid >= target) {
                    await closeTrade(trade, target);
                }
            }
        }).catch(() => {
            report("error", "Could not evaluate a tracked trade.");
        }).finally(() => {
            if (assetQueues.get(assetId) === queued) assetQueues.delete(assetId);
        });
        assetQueues.set(assetId, queued);
    };

    const reconcileClosingTrades = async () => {
        const closingTrades = await db.select().from(trackedTrades).where(and(
            eq(trackedTrades.userId, userId),
            eq(trackedTrades.status, "closing"),
        ));

        for (const trade of closingTrades) {
            if (!trade.exitOrderId) {
                uncertainAssets.add(trade.assetId);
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
                    uncertainAssets.add(trade.assetId);
                    report("error", "A prior sell could not be verified; the trade remains claimed for review.", trade.id);
                }
            } catch {
                uncertainAssets.add(trade.assetId);
                report("error", "Could not verify a prior sell; the trade remains claimed for review.", trade.id);
            }
        }
    };

    const consume = async (current: MarketSubscription, currentGeneration: number) => {
        try {
            for await (const event of current) {
                if (stopped || generation !== currentGeneration) break;
                if (event.type === "book") {
                    queueBid(event.payload.assetId, bestBidFromBook(event.payload.bids));
                } else if (event.type === "best_bid_ask") {
                    const bestBid = event.payload.bestBid == null ? null : Number(event.payload.bestBid);
                    queueBid(event.payload.assetId, bestBid);
                } else if (event.type === "price_change") {
                    for (const change of event.payload.priceChanges) {
                        const bestBid = change.bestBid == null ? null : Number(change.bestBid);
                        queueBid(change.assetId, bestBid);
                    }
                }
            }
            if (!stopped && generation === currentGeneration) {
                subscription = undefined;
                report("warn", "Polymarket market-price subscription ended; reconnecting.");
                reconnectTimer = setTimeout(() => void refresh().catch(() => undefined), RECONNECT_INTERVAL_MS);
            }
        } catch {
            if (!stopped && generation === currentGeneration) {
                subscription = undefined;
                report("error", "Polymarket market-price subscription failed; retrying shortly.");
                reconnectTimer = setTimeout(() => void refresh().catch(() => undefined), RECONNECT_INTERVAL_MS);
            }
        }
    };

    async function refresh() {
        if (stopped || refreshInProgress) return;
        refreshInProgress = true;
        try {
            const rows = await db.select().from(trackedTrades).where(and(
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.status, "tracking"),
            ));
            trades.clear();
            for (const row of rows) trades.set(row.id, row);

            const nextAssets = [...new Set(rows.map((row) => row.assetId))].sort();
            const assetsChanged = nextAssets.length !== subscribedAssetIds.length
                || nextAssets.some((assetId, index) => assetId !== subscribedAssetIds[index]);
            if (assetsChanged || (!subscription && nextAssets.length > 0)) {
                generation += 1;
                const currentGeneration = generation;
                const previous = subscription;
                subscription = undefined;
                subscribedAssetIds = nextAssets;
                if (previous) await previous.close().catch(() => undefined);
                if (nextAssets.length) {
                    try {
                        const nextSubscription = await publicClient.client.subscribe([
                            { topic: "market", assetIds: nextAssets },
                        ]);
                        if (stopped || currentGeneration !== generation) {
                            await nextSubscription.close().catch(() => undefined);
                        } else {
                            subscription = nextSubscription;
                            if (reconnectTimer) clearTimeout(reconnectTimer);
                            reconnectTimer = undefined;
                            void consume(nextSubscription, currentGeneration);
                        }
                    } catch {
                        report("error", "Could not subscribe to Polymarket market prices; retrying shortly.");
                        if (!stopped) {
                            reconnectTimer = setTimeout(() => void refresh().catch(() => undefined), RECONNECT_INTERVAL_MS);
                        }
                    }
                }
            }
        } catch {
            report("error", "Could not refresh this user's tracked trades.");
        } finally {
            refreshInProgress = false;
        }
    }

    runningBots.set(userId, handle);
    try {
        await reconcileClosingTrades();
        await refresh();
        refreshTimer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
        return handle;
    } catch (error) {
        await stop();
        throw error;
    }
}
