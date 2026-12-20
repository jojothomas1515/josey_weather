import assert from "node:assert/strict";
import { test } from "node:test";
import type { BotWorkerRuntimeStore } from "@/bot/worker";
import { runBotWorker } from "@/bot/worker";

type RuntimeRow = {
    userId: string;
    botType: string;
    mode: "paper" | "live";
    desiredState: "running" | "stopped";
    leaseOwner: string | null;
    leaseExpiresAt: number;
    lastError: string | null;
};

class MemoryRuntimeStore implements BotWorkerRuntimeStore {
    readonly rows = new Map<string, RuntimeRow>();
    private readonly leaseMs: number;

    constructor(leaseMs = 1_000) {
        this.leaseMs = leaseMs;
    }

    add(userId: string, botType: string, desiredState: RuntimeRow["desiredState"] = "running") {
        const row: RuntimeRow = { userId, botType, mode: "live", desiredState, leaseOwner: null, leaseExpiresAt: 0, lastError: null };
        this.rows.set(this.key(userId, botType), row);
        return row;
    }

    expire(userId: string, botType: string) {
        const row = this.rows.get(this.key(userId, botType));
        if (row) row.leaseExpiresAt = Date.now() - 1;
    }

    async listRequestedBots() {
        return [...this.rows.values()]
            .filter((row) => row.desiredState === "running")
            .map(({ userId, botType }) => ({ userId, botType }));
    }

    async claimBotLease(userId: string, botType: string, workerId: string) {
        const row = this.rows.get(this.key(userId, botType));
        if (!row || row.desiredState !== "running") return null;
        if (row.leaseOwner && row.leaseOwner !== workerId && row.leaseExpiresAt > Date.now()) return null;
        row.leaseOwner = workerId;
        row.leaseExpiresAt = Date.now() + this.leaseMs;
        row.lastError = null;
        return row.mode;
    }

    async renewBotLease(userId: string, botType: string, workerId: string, mode: RuntimeRow["mode"]) {
        const row = this.rows.get(this.key(userId, botType));
        if (!row || row.leaseOwner !== workerId || row.mode !== mode || row.desiredState !== "running" || row.leaseExpiresAt <= Date.now()) return false;
        row.leaseExpiresAt = Date.now() + this.leaseMs;
        return true;
    }

    async releaseBotLease(userId: string, botType: string, workerId: string) {
        const row = this.rows.get(this.key(userId, botType));
        if (row?.leaseOwner === workerId) {
            row.leaseOwner = null;
            row.leaseExpiresAt = 0;
        }
    }

    async recordBotStartupError(userId: string, botType: string, workerId: string) {
        const row = this.rows.get(this.key(userId, botType));
        if (row?.leaseOwner === workerId) row.lastError = "Bot startup failed.";
    }

    private key(userId: string, botType: string) {
        return JSON.stringify([userId, botType]);
    }
}

function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

test("workers claim each user and bot type once; requested types stop independently", async () => {
    const store = new MemoryRuntimeStore();
    store.add("user-a", "tracked-trades");
    store.add("user-a", "weather-alerts");
    const starts = new Map<string, number>();
    const stops = new Map<string, number>();
    const handlers: Record<string, { start: (userId: string) => Promise<{ stop: () => Promise<void> }> }> = Object.fromEntries(["tracked-trades", "weather-alerts"].map((botType) => [botType, {
        start: async (userId: string) => {
            const key = `${userId}:${botType}`;
            starts.set(key, (starts.get(key) ?? 0) + 1);
            return { stop: async () => { stops.set(key, (stops.get(key) ?? 0) + 1); } };
        },
    }]));
    const first = new AbortController();
    const second = new AbortController();
    const options = { store, handlers, pollIntervalMs: 5, heartbeatIntervalMs: 20 };
    const firstWorker = runBotWorker(first.signal, { ...options, workerId: "worker-a" });
    const secondWorker = runBotWorker(second.signal, { ...options, workerId: "worker-b" });

    await delay(60);
    assert.equal(starts.get("user-a:tracked-trades"), 1);
    assert.equal(starts.get("user-a:weather-alerts"), 1);

    store.rows.get(JSON.stringify(["user-a", "tracked-trades"]))!.desiredState = "stopped";
    await delay(30);
    assert.equal(stops.get("user-a:tracked-trades"), 1);
    assert.equal(stops.get("user-a:weather-alerts") ?? 0, 0);

    first.abort();
    second.abort();
    await Promise.all([firstWorker, secondWorker]);
    assert.equal(stops.get("user-a:weather-alerts"), 1);
});

test("a second worker takes over an expired lease and the old owner stops when it detects lease loss", async () => {
    const store = new MemoryRuntimeStore(300);
    store.add("user-b", "tracked-trades");
    let starts = 0;
    let stops = 0;
    const handlers = {
        "tracked-trades": {
            start: async () => {
                starts += 1;
                return { stop: async () => { stops += 1; } };
            },
        },
    };
    const first = new AbortController();
    const second = new AbortController();
    const firstWorker = runBotWorker(first.signal, {
        workerId: "worker-old",
        store,
        handlers,
        pollIntervalMs: 5,
        heartbeatIntervalMs: 100,
    });
    await delay(15);
    store.expire("user-b", "tracked-trades");
    const secondWorker = runBotWorker(second.signal, {
        workerId: "worker-new",
        store,
        handlers,
        pollIntervalMs: 5,
        heartbeatIntervalMs: 100,
    });

    await delay(130);
    assert.equal(starts, 2);
    assert.ok(stops >= 1);

    first.abort();
    second.abort();
    await Promise.all([firstWorker, secondWorker]);
});
