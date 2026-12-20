import "server-only";

import type { BotMode, TradeExecutor, WatchedTrade } from "@/bot/executors/types";
import { report } from "@/bot/report";
import publicClient from "@/services/polymarket";

const REFRESH_INTERVAL_MS = 15_000;
const OUTDATED_CHECK_INTERVAL_MS = 60_000;
const RECONNECT_INTERVAL_MS = 5_000;

type MarketSubscription = Awaited<ReturnType<typeof publicClient.client.subscribe>>;

export type TrackedTradeBotHandle = {
    userId: string;
    mode: BotMode;
    stop: () => Promise<void>;
};

const runningBots = new Map<string, TrackedTradeBotHandle>();
const startingBots = new Map<string, Promise<TrackedTradeBotHandle>>();

function bestBidFromBook(bids: Array<{ price: string }>): number | null {
    const prices = bids.map(({ price }) => Number(price)).filter((price) => Number.isFinite(price) && price > 0);
    return prices.length ? Math.max(...prices) : null;
}

/** Loads only the code for the chosen mode, so a paper bot never loads the signing client. */
async function createExecutor(userId: string, mode: BotMode): Promise<TradeExecutor> {
    if (mode === "live") {
        const { createLiveExecutor } = await import("@/bot/executors/live");
        return createLiveExecutor(userId);
    }
    const { createPaperExecutor } = await import("@/bot/executors/paper");
    return createPaperExecutor(userId);
}

/**
 * Starts a server-side watcher for one user's tracked trades, either live or on paper.
 * This function is intentionally not wired to a route or server startup.
 */
export async function startTrackedTradeBot(userId: string, mode: BotMode): Promise<TrackedTradeBotHandle> {
    if (!userId.trim()) throw new Error("A user ID is required to start the tracked-trade bot.");

    const existingBot = runningBots.get(userId) ?? await startingBots.get(userId);
    if (existingBot) {
        if (existingBot.mode !== mode) throw new Error("This bot is already running in the other mode.");
        return existingBot;
    }

    const startPromise = createTrackedTradeBot(userId, mode);
    startingBots.set(userId, startPromise);
    try {
        return await startPromise;
    } finally {
        if (startingBots.get(userId) === startPromise) startingBots.delete(userId);
    }
}

async function createTrackedTradeBot(userId: string, mode: BotMode): Promise<TrackedTradeBotHandle> {
    const executor = await createExecutor(userId, mode);
    let stopped = false;
    let generation = 0;
    let subscription: MarketSubscription | undefined;
    let subscribedAssetIds: string[] = [];
    let refreshTimer: ReturnType<typeof setInterval> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let outdatedTimer: ReturnType<typeof setInterval> | undefined;
    let outdatedCheck: Promise<void> | undefined;
    let refreshInProgress = false;
    const shutdownController = new AbortController();
    const trades = new Map<string, WatchedTrade>();
    const assetQueues = new Map<string, Promise<void>>();
    const uncertainAssets = new Set<string>();

    const stop = async () => {
        if (stopped) return;
        stopped = true;
        shutdownController.abort();
        generation += 1;
        if (refreshTimer) clearInterval(refreshTimer);
        if (reconnectTimer) clearTimeout(reconnectTimer);
        if (outdatedTimer) clearInterval(outdatedTimer);
        refreshTimer = undefined;
        outdatedTimer = undefined;
        reconnectTimer = undefined;
        const current = subscription;
        subscription = undefined;
        if (current) await current.close().catch(() => undefined);
        await Promise.allSettled([...assetQueues.values(), outdatedCheck]);
        if (runningBots.get(userId) === handle) runningBots.delete(userId);
    };

    const handle: TrackedTradeBotHandle = { userId, mode, stop };

    const closeTrade = async (trade: WatchedTrade, minimumPrice: number): Promise<void> => {
        const outcome = await executor.close(trade, minimumPrice, shutdownController.signal);
        if (outcome === "blocked") uncertainAssets.add(trade.assetId);
        if (outcome !== "retry") trades.delete(trade.id);
    };

    const queueBid = (assetId: string, bestBid: number | null) => {
        if (bestBid === null || !Number.isFinite(bestBid) || bestBid <= 0 || stopped || uncertainAssets.has(assetId)) return;
        const prior = assetQueues.get(assetId) ?? Promise.resolve();
        const queued = prior.then(async () => {
            const matchingTrades = [...trades.values()]
                .filter((trade) => trade.assetId === assetId)
                .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
            for (const trade of matchingTrades) {
                if (stopped) break;
                if (trade.targetPrice !== null && bestBid >= trade.targetPrice) {
                    await closeTrade(trade, trade.targetPrice);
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
            const rows = await executor.listTracking();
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

    const checkOutdated = () => {
        if (stopped || outdatedCheck || !executor.removeOutdated) return;
        outdatedCheck = executor.removeOutdated()
            .catch(() => report("warn", "Could not check for targets that are out of date."))
            .finally(() => { outdatedCheck = undefined; });
    };

    runningBots.set(userId, handle);
    try {
        for (const assetId of await executor.reconcile()) uncertainAssets.add(assetId);
        await refresh();
        refreshTimer = setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
        if (executor.removeOutdated) outdatedTimer = setInterval(checkOutdated, OUTDATED_CHECK_INTERVAL_MS);
        return handle;
    } catch (error) {
        await stop();
        throw error;
    }
}
