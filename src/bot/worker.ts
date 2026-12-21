import "server-only";

import { randomUUID } from "node:crypto";
import type { BotMode } from "@/bot/executors/types";
import { botRegistry, isBotType, type BotType, type BotHandle } from "@/bot/registry";
import {
    claimBotLease,
    listRequestedBots,
    recordBotStartupError,
    releaseBotLease,
    renewBotLease,
} from "@/bot/control";
import db from "@/lib/drizzle";
import { settleResolvedPaperPositions } from "@/lib/paper-settlement";
import publicClient from "@/services/polymarket";

const WORKER_POLL_MS = 5_000;
const LEASE_HEARTBEAT_MS = 15_000;
const START_FAILURE_BACKOFF_MS = 60_000;
const PAPER_SETTLEMENT_INTERVAL_MS = 5 * 60_000;

export type BotWorkerRuntimeStore = {
    listRequestedBots: () => Promise<Array<{ userId: string; botType: string }>>;
    claimBotLease: (userId: string, botType: string, workerId: string) => Promise<BotMode | null>;
    renewBotLease: (userId: string, botType: string, workerId: string, mode: BotMode) => Promise<boolean>;
    releaseBotLease: (userId: string, botType: string, workerId: string) => Promise<void>;
    recordBotStartupError: (userId: string, botType: string, workerId: string) => Promise<void>;
};

type WorkerHandlers = Readonly<Record<string, { start: (userId: string, mode: BotMode) => Promise<BotHandle> }>>;

export type BotWorkerOptions = {
    workerId?: string;
    pollIntervalMs?: number;
    heartbeatIntervalMs?: number;
    startFailureBackoffMs?: number;
    handlers?: WorkerHandlers;
    store?: BotWorkerRuntimeStore;
    /** Pays out resolved paper positions. Defaults to the database only when no custom store is given. */
    settlePaperPositions?: () => Promise<unknown>;
    paperSettlementIntervalMs?: number;
};

const postgresStore: BotWorkerRuntimeStore = {
    listRequestedBots,
    claimBotLease: (userId, botType, workerId) => claimBotLease(userId, botType as BotType, workerId),
    renewBotLease: (userId, botType, workerId, mode) => renewBotLease(userId, botType as BotType, workerId, mode),
    releaseBotLease: (userId, botType, workerId) => releaseBotLease(userId, botType as BotType, workerId),
    recordBotStartupError: (userId, botType, workerId) => recordBotStartupError(userId, botType as BotType, workerId),
};

type RunningBot = {
    key: string;
    userId: string;
    botType: BotType;
    handle: BotHandle;
    heartbeat: ReturnType<typeof setInterval>;
    heartbeatInProgress: boolean;
    stopping: boolean;
    stopPromise?: Promise<void>;
};

function botKey(userId: string, botType: string) {
    return JSON.stringify([userId, botType]);
}

function waitForPoll(signal: AbortSignal, pollIntervalMs: number): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) {
            resolve();
            return;
        }
        const timeout = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            resolve();
        }, pollIntervalMs);
        const onAbort = () => {
            clearTimeout(timeout);
            signal.removeEventListener("abort", onAbort);
            resolve();
        };
        signal.addEventListener("abort", onAbort, { once: true });
    });
}

export async function runBotWorker(signal: AbortSignal, options: BotWorkerOptions = {}): Promise<void> {
    const workerId = options.workerId ?? randomUUID();
    const pollIntervalMs = options.pollIntervalMs ?? WORKER_POLL_MS;
    const heartbeatIntervalMs = options.heartbeatIntervalMs ?? LEASE_HEARTBEAT_MS;
    const startFailureBackoffMs = options.startFailureBackoffMs ?? START_FAILURE_BACKOFF_MS;
    const handlers: WorkerHandlers = options.handlers ?? botRegistry;
    const store = options.store ?? postgresStore;
    const settlePaperPositions = options.settlePaperPositions
        ?? (options.store ? undefined : () => settleResolvedPaperPositions(db, publicClient));
    const running = new Map<string, RunningBot>();
    const pendingStops = new Set<Promise<void>>();
    const failedStartUntil = new Map<string, number>();
    const failedStartLeases = new Map<string, { userId: string; botType: BotType }>();

    const stopBot = async (bot: RunningBot) => {
        if (bot.stopPromise) return bot.stopPromise;
        bot.stopping = true;
        clearInterval(bot.heartbeat);
        running.delete(bot.key);
        const stopPromise = (async () => {
            try {
                await bot.handle.stop();
            } catch {
                console.error("Bot shutdown failed.", { botType: bot.botType });
            }
            await store.releaseBotLease(bot.userId, bot.botType, workerId).catch(() => undefined);
        })();
        bot.stopPromise = stopPromise;
        pendingStops.add(stopPromise);
        void stopPromise.finally(() => pendingStops.delete(stopPromise));
        return stopPromise;
    };

    const startRequestedBot = async (userId: string, botType: BotType) => {
        const key = botKey(userId, botType);
        if ((failedStartUntil.get(key) ?? 0) > Date.now()) return;
        if (running.has(key)) return;
        const mode = await store.claimBotLease(userId, botType, workerId);
        if (!mode) return;

        let handle: BotHandle;
        try {
            const handler = handlers[botType];
            if (!handler) {
                await store.releaseBotLease(userId, botType, workerId).catch(() => undefined);
                return;
            }
            handle = await handler.start(userId, mode);
        } catch {
            console.error("Bot startup failed.", { botType });
            const retained = await store.claimBotLease(userId, botType, workerId).catch(() => null);
            if (retained) {
                await store.recordBotStartupError(userId, botType, workerId).catch(() => undefined);
                failedStartUntil.set(key, Date.now() + startFailureBackoffMs);
                failedStartLeases.set(key, { userId, botType });
            } else {
                await store.releaseBotLease(userId, botType, workerId).catch(() => undefined);
            }
            return;
        }
        failedStartUntil.delete(key);
        failedStartLeases.delete(key);

        if (signal.aborted) {
            await handle.stop().catch(() => undefined);
            await store.releaseBotLease(userId, botType, workerId).catch(() => undefined);
            return;
        }

        const bot: RunningBot = {
            key,
            userId,
            botType,
            handle,
            heartbeat: setInterval(() => {
                if (bot.heartbeatInProgress || bot.stopping) return;
                bot.heartbeatInProgress = true;
                void store.renewBotLease(userId, botType, workerId, mode)
                    .then((renewed) => {
                        if (!renewed) {
                            console.error("Bot lease was lost; stopping the bot.", { botType });
                            void stopBot(bot);
                        }
                    })
                    .catch(() => {
                        console.error("Bot lease renewal failed; stopping the bot.", { botType });
                        void stopBot(bot);
                    })
                    .finally(() => {
                        bot.heartbeatInProgress = false;
                    });
            }, heartbeatIntervalMs),
            heartbeatInProgress: false,
            stopping: false,
        };
        running.set(key, bot);
    };

    const reconcile = async () => {
        const requested = await store.listRequestedBots();
        const desiredKeys = new Set(requested.map((row) => botKey(row.userId, row.botType)));

        for (const [key, failedLease] of failedStartLeases) {
            if (desiredKeys.has(key)) continue;
            await store.releaseBotLease(failedLease.userId, failedLease.botType, workerId).catch(() => undefined);
            failedStartLeases.delete(key);
            failedStartUntil.delete(key);
        }

        for (const bot of running.values()) {
            if (!desiredKeys.has(bot.key)) await stopBot(bot);
        }

        for (const row of requested) {
            if (signal.aborted) return;
            if (handlers[row.botType] && (isBotType(row.botType) || options.handlers?.[row.botType])) {
                await startRequestedBot(row.userId, row.botType as BotType);
            }
        }
    };

    // Runs beside the bots, so slow or failing settlement never delays a sell.
    let settlement: Promise<void> | undefined;
    const settle = () => {
        if (!settlePaperPositions || settlement || signal.aborted) return;
        settlement = settlePaperPositions()
            .then(() => undefined, () => console.error("Could not check paper positions for settlement."))
            .finally(() => { settlement = undefined; });
    };
    settle();
    const settlementTimer = setInterval(settle, options.paperSettlementIntervalMs ?? PAPER_SETTLEMENT_INTERVAL_MS);

    try {
        while (!signal.aborted) {
            try {
                await reconcile();
            } catch {
                console.error("Could not reconcile requested bots.");
            }
            await waitForPoll(signal, pollIntervalMs);
        }
    } finally {
        clearInterval(settlementTimer);
        await Promise.all([...running.values()].map(stopBot));
        await Promise.all([...pendingStops]);
        await Promise.all([...failedStartLeases.values()].map(({ userId, botType }) =>
            store.releaseBotLease(userId, botType, workerId).catch(() => undefined),
        ));
        await settlement;
    }
}
