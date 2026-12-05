import "server-only";

import { and, eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { trackedTrades } from "@/db/schema/tracked-trades";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import publicClient from "@/services/polymarket";
import type { PolyMarketSecure } from "@/services/polymarket-secure";

const REFRESH_INTERVAL_MS = 15_000;
const RECONNECT_INTERVAL_MS = 5_000;

type TrackedTrade = typeof trackedTrades.$inferSelect;
type AuthenticatedClient = Awaited<ReturnType<PolyMarketSecure["connect"]>>;
type MarketSubscription = Awaited<ReturnType<typeof publicClient.client.subscribe>>;
type PolymarketOrderResponse = Awaited<ReturnType<AuthenticatedClient["placeMarketOrder"]>>;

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

function targetPriceForTrade(trade: TrackedTrade): number | null {
    const entryPrice = Number(trade.entryPricePerShare);
    const target = trade.exitProfitMode === "percentage"
        ? entryPrice * (1 + Number(trade.targetProfitPercent) / 100)
        : Number(trade.targetProfitPricePerShare);

    return Number.isFinite(target) && target > 0 && target <= 1 ? target : null;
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
    const trades = new Map<string, TrackedTrade>();
    const assetQueues = new Map<string, Promise<void>>();

    const stop = async () => {
        if (stopped) return;
        stopped = true;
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

    const closeTrade = async (
        trade: TrackedTrade,
        minimumPrice: number,
        availablePositionShares?: number,
    ): Promise<number | undefined> => {
        const [claimed] = await db.update(trackedTrades)
            .set({ status: "closing" })
            .where(and(
                eq(trackedTrades.id, trade.id),
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.status, "tracking"),
            ))
            .returning();
        if (!claimed) return availablePositionShares;

        let response: PolymarketOrderResponse;
        let remainingShares = availablePositionShares;
        try {
            const currentShares = remainingShares ?? await account.client.getCurrentPositionSize(
                account.privateKey, trade.assetId, trade.conditionId,
            );
            remainingShares = currentShares;
            const entryShares = Number(trade.entryShares);
            const sellShares = Math.min(entryShares, currentShares);
            if (!Number.isFinite(sellShares) || sellShares <= 0) {
                await releaseClaim(trade.id);
                report("warn", "Tracked trade reached its target but no current shares were found; leaving it active.", trade.id);
                return 0;
            }
            if (stopped) {
                await releaseClaim(trade.id);
                return currentShares;
            }

            response = await account.client.placeMarketSellOrder(
                account.privateKey,
                trade.assetId,
                sellShares,
                minimumPrice,
            );
            if (response.ok && response.status === "matched") {
                remainingShares = Math.max(0, currentShares - sellShares);
                trades.delete(trade.id);
            }
        } catch {
            await releaseClaim(trade.id).catch(() => undefined);
            report("error", "Could not submit the tracked-trade close; the trade remains eligible for retry.", trade.id);
            return remainingShares;
        }

        if (!response.ok || response.status !== "matched") {
            await releaseClaim(trade.id).catch(() => undefined);
            report("warn", response.ok
                ? "Take-profit sell did not fill; it will be retried on a later price update."
                : `Take-profit sell was rejected (${response.code}); the trade remains eligible for retry.`, trade.id);
            return remainingShares;
        }

        try {
            const updated = await db.update(trackedTrades)
                .set({ status: "closed", exitOrderId: response.orderId, closedAt: new Date() })
                .where(and(
                    eq(trackedTrades.id, trade.id),
                    eq(trackedTrades.userId, userId),
                    eq(trackedTrades.status, "closing"),
                ))
                .returning({ id: trackedTrades.id });
            if (!updated.length) {
                report("error", "Sell filled, but the close status could not be saved; row remains claimed.", trade.id);
                return;
            }
            report("info", "Tracked trade closed after its take-profit order filled.", trade.id);
        } catch {
            // Keep the row in `closing`: reverting it could submit a duplicate sell.
            report("error", "Sell filled, but the close status could not be saved; row remains claimed.", trade.id);
        }
        return remainingShares;
    };

    const queueBid = (assetId: string, bestBid: number | null) => {
        if (bestBid === null || !Number.isFinite(bestBid) || bestBid <= 0 || stopped) return;
        const prior = assetQueues.get(assetId) ?? Promise.resolve();
        const queued = prior.then(async () => {
            const matchingTrades = [...trades.values()]
                .filter((trade) => trade.assetId === assetId && trade.status === "tracking")
                .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
            let availablePositionShares: number | undefined;
            for (const trade of matchingTrades) {
                if (stopped) break;
                const target = targetPriceForTrade(trade);
                if (target !== null && bestBid >= target) {
                    const remaining = await closeTrade(trade, target, availablePositionShares);
                    if (remaining !== undefined) availablePositionShares = remaining;
                }
            }
        }).catch(() => {
            report("error", "Could not evaluate a tracked trade.");
        }).finally(() => {
            if (assetQueues.get(assetId) === queued) assetQueues.delete(assetId);
        });
        assetQueues.set(assetId, queued);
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
        await refresh();
        refreshTimer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
        return handle;
    } catch (error) {
        await stop();
        throw error;
    }
}
