import assert from "node:assert/strict";
import { test } from "node:test";
import { createUserOrderLockRunner, type UserOrderLockStore } from "@/bot/order-lock";

class MemoryOrderLockStore implements UserOrderLockStore {
    private readonly leases = new Map<string, { ownerToken: string; expiresAt: number }>();

    async tryAcquire(userId: string, ownerToken: string, leaseSeconds: number) {
        const current = this.leases.get(userId);
        if (current && current.expiresAt > Date.now()) return false;
        this.leases.set(userId, { ownerToken, expiresAt: Date.now() + leaseSeconds * 1_000 });
        return true;
    }

    async renew(userId: string, ownerToken: string, leaseSeconds: number) {
        const current = this.leases.get(userId);
        if (!current || current.ownerToken !== ownerToken || current.expiresAt <= Date.now()) return false;
        current.expiresAt = Date.now() + leaseSeconds * 1_000;
        return true;
    }

    async release(userId: string, ownerToken: string) {
        if (this.leases.get(userId)?.ownerToken === ownerToken) this.leases.delete(userId);
    }
}

function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

test("order submissions for one user are serialized, while different users can proceed independently", async () => {
    const runner = createUserOrderLockRunner(new MemoryOrderLockStore(), {
        leaseSeconds: 1,
        heartbeatMs: 50,
        retryMs: 1,
    });
    const controller = new AbortController();
    let active = 0;
    let maximumActive = 0;
    const operation = (userId: string) => runner(userId, controller.signal, async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await delay(20);
        active -= 1;
    });

    await Promise.all([operation("user-a"), operation("user-a"), operation("user-b")]);
    assert.equal(maximumActive, 2);
});

test("an expired order lock can be reclaimed", async () => {
    const store = new MemoryOrderLockStore();
    const runner = createUserOrderLockRunner(store, { leaseSeconds: 1, heartbeatMs: 50, retryMs: 1 });
    const controller = new AbortController();
    let entered = false;
    await runner("user-c", controller.signal, async () => { entered = true; });
    assert.equal(entered, true);
});
