import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import db from "@/lib/drizzle";
import { botOrderLocks } from "@/db/schema/bot-order-lock";

const LOCK_LEASE_SECONDS = 60;
const LOCK_HEARTBEAT_MS = 15_000;
const LOCK_RETRY_MS = 250;

export type UserOrderLockStore = {
    tryAcquire: (userId: string, ownerToken: string, leaseSeconds: number) => Promise<boolean>;
    renew: (userId: string, ownerToken: string, leaseSeconds: number) => Promise<boolean>;
    release: (userId: string, ownerToken: string) => Promise<void>;
};

export type UserOrderLockOptions = {
    leaseSeconds?: number;
    heartbeatMs?: number;
    retryMs?: number;
};

function waitForRetry(signal: AbortSignal, retryMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new Error("Order lock wait was cancelled."));
            return;
        }
        const timeout = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            resolve();
        }, retryMs);
        const onAbort = () => {
            clearTimeout(timeout);
            signal.removeEventListener("abort", onAbort);
            reject(new Error("Order lock wait was cancelled."));
        };
        signal.addEventListener("abort", onAbort, { once: true });
    });
}

async function tryAcquire(userId: string, ownerToken: string, leaseSeconds: number): Promise<boolean> {
    const [claimed] = await db.insert(botOrderLocks)
        .values({
            userId,
            ownerToken,
            leaseExpiresAt: sql`now() + (${leaseSeconds} * interval '1 second')`,
            heartbeatAt: sql`now()`,
        })
        .onConflictDoUpdate({
            target: botOrderLocks.userId,
            set: {
                ownerToken,
                leaseExpiresAt: sql`now() + (${leaseSeconds} * interval '1 second')`,
                heartbeatAt: sql`now()`,
            },
            setWhere: sql`${botOrderLocks.leaseExpiresAt} <= now()`,
        })
        .returning({ userId: botOrderLocks.userId });
    return Boolean(claimed);
}

async function renew(userId: string, ownerToken: string, leaseSeconds: number): Promise<boolean> {
    const [renewed] = await db.update(botOrderLocks)
        .set({
            leaseExpiresAt: sql`now() + (${leaseSeconds} * interval '1 second')`,
            heartbeatAt: sql`now()`,
        })
        .where(and(
            eq(botOrderLocks.userId, userId),
            eq(botOrderLocks.ownerToken, ownerToken),
            sql`${botOrderLocks.leaseExpiresAt} > now()`,
        ))
        .returning({ userId: botOrderLocks.userId });
    return Boolean(renewed);
}

async function release(userId: string, ownerToken: string): Promise<void> {
    await db.delete(botOrderLocks).where(and(
        eq(botOrderLocks.userId, userId),
        eq(botOrderLocks.ownerToken, ownerToken),
    ));
}

const postgresStore: UserOrderLockStore = { tryAcquire, renew, release };

/** Serializes Polymarket order submissions across all bot types for one user. */
export function createUserOrderLockRunner(
    store: UserOrderLockStore,
    options: UserOrderLockOptions = {},
) {
    const leaseSeconds = options.leaseSeconds ?? LOCK_LEASE_SECONDS;
    const heartbeatMs = options.heartbeatMs ?? LOCK_HEARTBEAT_MS;
    const retryMs = options.retryMs ?? LOCK_RETRY_MS;

    return async function withUserOrderLock<T>(
        userId: string,
        signal: AbortSignal,
        operation: (signal: AbortSignal) => Promise<T>,
    ): Promise<T> {
        const ownerToken = randomUUID();
        while (!signal.aborted) {
            if (await store.tryAcquire(userId, ownerToken, leaseSeconds)) break;
            await waitForRetry(signal, retryMs);
        }
        if (signal.aborted) throw new Error("Order lock wait was cancelled.");

        const leaseLost = new AbortController();
        const operationSignal = AbortSignal.any([signal, leaseLost.signal]);
        let heartbeatInProgress = false;
        const heartbeatTimer = setInterval(() => {
            if (heartbeatInProgress || leaseLost.signal.aborted) return;
            heartbeatInProgress = true;
            void store.renew(userId, ownerToken, leaseSeconds)
                .then((renewed) => {
                    if (!renewed) leaseLost.abort();
                })
                .catch(() => leaseLost.abort())
                .finally(() => {
                    heartbeatInProgress = false;
                });
        }, heartbeatMs);

        try {
            if (operationSignal.aborted) throw new Error("Order lock was lost before the operation started.");
            return await operation(operationSignal);
        } finally {
            clearInterval(heartbeatTimer);
            await store.release(userId, ownerToken).catch(() => undefined);
        }
    };
}

export const withUserOrderLock = createUserOrderLockRunner(postgresStore);
