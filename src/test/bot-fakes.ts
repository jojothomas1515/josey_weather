import db from "@/lib/drizzle";
import type { PaperDatabase } from "@/lib/paper-account";
import publicClient from "@/services/polymarket";

const WAIT_LIMIT_MS = 5_000;

/** Points the app's shared database object at the in-memory one. */
export function useTestDatabase(database: PaperDatabase) {
    for (const method of ["select", "selectDistinct", "insert", "update", "delete", "transaction"] as const) {
        Object.defineProperty(db, method, { configurable: true, value: database[method].bind(database) });
    }
}

type PriceEvent = { type: "best_bid_ask"; payload: { assetId: string; bestBid: string } };

/** Replaces the live price feed. `bid` resolves once the bot has read the price. */
export function fakeMarketPrices(client: Record<string, unknown> = {}) {
    const queue: PriceEvent[] = [];
    const idleListeners = new Set<() => void>();
    let wake: (() => void) | undefined;
    let closed = false;

    const subscription = {
        close: async () => {
            closed = true;
            wake?.();
        },
        async *[Symbol.asyncIterator]() {
            while (!closed) {
                const next = queue.shift();
                if (next) {
                    yield next;
                    continue;
                }
                for (const listener of idleListeners) listener();
                idleListeners.clear();
                await new Promise<void>((resolve) => { wake = resolve; });
            }
        },
    };
    Object.defineProperty(publicClient, "client", {
        configurable: true,
        value: { ...client, subscribe: async () => subscription },
    });

    return {
        bid: async (assetId: string, bestBid: string) => {
            const read = new Promise<void>((resolve) => idleListeners.add(resolve));
            queue.push({ type: "best_bid_ask", payload: { assetId, bestBid } });
            wake?.();
            await read;
        },
    };
}

/** Collects bot log messages so a test can wait for the result it needs. */
export function captureReports() {
    const original = { info: console.info, warn: console.warn, error: console.error };
    const messages: string[] = [];
    const listeners = new Set<() => void>();
    for (const level of ["info", "warn", "error"] as const) {
        console[level] = (...values: unknown[]) => {
            messages.push(String(values[0]));
            for (const listener of [...listeners]) listener();
        };
    }
    return {
        messages,
        restore: () => Object.assign(console, original),
        waitFor: (pattern: RegExp) => new Promise<void>((resolve, reject) => {
            const check = () => {
                if (!messages.some((message) => pattern.test(message))) return;
                clearTimeout(timeout);
                listeners.delete(check);
                resolve();
            };
            const timeout = setTimeout(() => {
                listeners.delete(check);
                reject(new Error(`No message matched ${pattern}. Saw: ${messages.join(" | ") || "nothing"}`));
            }, WAIT_LIMIT_MS);
            listeners.add(check);
            check();
        }),
    };
}
