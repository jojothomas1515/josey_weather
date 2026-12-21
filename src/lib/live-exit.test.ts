import "@/test/test-env";
import assert from "node:assert/strict";
import { afterEach, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { UserInputError } from "@polymarket/client";
import { startTrackedTradeBot, type TrackedTradeBotHandle } from "@/bot/tracked-trade-bot";
import { sellLivePosition, type LiveExitAccount } from "@/lib/live-exit";
import { encryptPolymarketCredential } from "@/lib/polymarket-credentials-crypto";
import { stopTrackingTrade, trackLivePosition } from "@/lib/tracked-trades";
import { PolyMarketSecure } from "@/services/polymarket-secure";
import { captureReports, fakeMarketPrices, useTestDatabase } from "@/test/bot-fakes";
import { createTestDatabase } from "@/test/test-database";

// A fake Polymarket account: nothing here can reach the real one.
let client: PGlite;
let sells: { assetId: string; shares: number; minPrice: number }[];
let held: number;
let respond: () => unknown;
let connect: () => Promise<unknown>;
let handle: TrackedTradeBotHandle | undefined;
let reports: ReturnType<typeof captureReports> | undefined;

const fake = {
    connect: () => connect(),
    getCurrentPositionSize: async () => held,
    listFilledBuys: async () => ["a", "b"].map((orderId) => ({ orderId, filledShares: "50" })),
    placeMarketSellOrder: async (_key: string, assetId: string, shares: number, minPrice: number) => {
        sells.push({ assetId, shares, minPrice });
        return respond();
    },
};
const account = { privateKey: "test-only", client: fake } as unknown as LiveExitAccount;
const filled = () => ({ ok: true, status: "matched", orderId: "exit-1", makingAmount: "100", takingAmount: "29.5" });
const exit = (lockWaitMs?: number) => sellLivePosition(account, {
    userId: "ann", assetId: "asset", conditionId: "condition", minPrice: 0.29,
}, lockWaitMs);

before(async () => {
    const context = await createTestDatabase();
    client = context.client;
    useTestDatabase(context.database);
    Object.assign(PolyMarketSecure.prototype, fake);
});

beforeEach(async () => {
    await client.exec(`TRUNCATE "user" CASCADE; TRUNCATE bot_order_locks;
        INSERT INTO "user" (id, name, email) VALUES ('ann', 'ann', 'ann@example.com'), ('bob', 'bob', 'bob@example.com')`);
    sells = [];
    held = 100;
    respond = filled;
    connect = async () => ({});
});

afterEach(async () => {
    await handle?.stop();
    handle = undefined;
    reports?.restore();
    reports = undefined;
});

async function track(orderId: string, { user = "ann", asset = "asset", status = "tracking", ageMinutes = 0 } = {}) {
    const updatedAt = new Date(Date.now() - ageMinutes * 60_000).toISOString();
    const { rows } = await client.query<{ id: string }>(
        `INSERT INTO tracked_trades (user_id, order_id, condition_id, asset_id, entry_price_per_share, entry_shares,
            exit_profit_mode, target_profit_price_per_share, status, updated_at)
         VALUES ($1, $2, 'condition', $3, 0.40, 50, 'price_per_share', 0.44, $4, $5) RETURNING id`,
        [user, orderId, asset, status, updatedAt],
    );
    return rows[0].id;
}

async function targets() {
    const { rows } = await client.query<{ order_id: string; status: string; exit_order_id: string | null }>(
        "SELECT order_id, status, exit_order_id FROM tracked_trades ORDER BY order_id",
    );
    return rows.map((row) => `${row.order_id} ${row.status} ${row.exit_order_id ?? "-"}`);
}

const locks = async () => (await client.query("SELECT 1 FROM bot_order_locks")).rows.length;

test("a filled exit sells everything once at the chosen minimum and ends every target on that outcome", async () => {
    await track("a");
    await track("b");
    await track("c", { asset: "other" });
    await track("d", { user: "bob" });
    held = 100.019;
    const result = await exit();
    assert.equal(result.status, "success");
    assert.match(result.message, /^Sold 100\.01 shares for \$29\.50/);
    assert.deepEqual(sells, [{ assetId: "asset", shares: 100.01, minPrice: 0.29 }]);
    assert.deepEqual(await targets(), ["a closed exit-1", "b closed exit-1", "c tracking -", "d tracking -"]);
    assert.equal(await locks(), 0);
});

test("a position that is not tracked can be exited", async () => {
    assert.equal((await exit()).status, "success");
    assert.equal(sells.length, 1);
});

test("an exit that does not fill sells nothing and keeps the targets", async () => {
    await track("a");
    respond = () => ({ ok: false, code: "fok_not_filled", message: "no" });
    const result = await exit();
    assert.equal(result.status, "error");
    assert.match(result.message, /not enough buyers/);
    assert.deepEqual(await targets(), ["a tracking -"]);
    assert.equal(await locks(), 0);
});

test("a rejected exit shows Polymarket's reason and keeps the targets", async () => {
    await track("a");
    respond = () => ({ ok: false, code: "insufficient_balance_or_allowance", message: "not enough balance" });
    assert.match((await exit()).message, /Nothing was sold.*not enough balance/);
    assert.deepEqual(await targets(), ["a tracking -"]);
});

test("an order that was never sent keeps the targets", async () => {
    await track("a");
    respond = () => { throw new UserInputError("bad price"); };
    assert.equal((await exit()).status, "error");
    assert.deepEqual(await targets(), ["a tracking -"]);
});

test("a failed sign-in sends nothing", async () => {
    await track("a");
    connect = async () => { throw new Error("offline"); };
    assert.equal((await exit()).status, "error");
    assert.equal(sells.length, 0);
    assert.deepEqual(await targets(), ["a tracking -"]);
});

test("an unconfirmed exit holds the targets and blocks a quick second try", async () => {
    await track("a");
    respond = () => { throw new Error("connection lost"); };
    assert.equal((await exit()).status, "uncertain");
    assert.deepEqual(await targets(), ["a closing -"]);
    respond = filled;
    assert.match((await exit()).message, /already in progress/);
    assert.equal(sells.length, 1);
});

test("a queued exit is unconfirmed and its order ID is saved", async () => {
    await track("a");
    respond = () => ({ ok: true, status: "delayed", orderId: "queued", makingAmount: "0", takingAmount: "0" });
    assert.equal((await exit()).status, "uncertain");
    assert.deepEqual(await targets(), ["a closing queued"]);
});

test("no shares left means no order, and the targets stay", async () => {
    await track("a");
    held = 0;
    assert.match((await exit()).message, /no shares left/);
    assert.equal(sells.length, 0);
    assert.deepEqual(await targets(), ["a tracking -"]);
});

test("a sale the bot has just started stops the exit; an old unfinished one does not", async () => {
    const id = await track("a", { status: "closing" });
    await track("b");
    assert.match((await exit()).message, /already in progress/);
    assert.equal(sells.length, 0);
    assert.deepEqual(await targets(), ["a closing -", "b tracking -"]);

    await client.query("UPDATE tracked_trades SET updated_at = $1 WHERE id = $2", [new Date(Date.now() - 5 * 60_000).toISOString(), id]);
    assert.equal((await exit()).status, "success");
    assert.deepEqual(await targets(), ["a closed exit-1", "b closed exit-1"]);
});

test("two exits at once sell once", async () => {
    await track("a");
    respond = () => {
        held = 0;
        return filled();
    };
    const results = await Promise.all([exit(), exit()]);
    assert.deepEqual(results.map((result) => result.status).sort(), ["error", "success"]);
    assert.equal(sells.length, 1);
    assert.deepEqual(await targets(), ["a closed exit-1"]);
});

test("a busy order lock gives up without selling", async () => {
    await track("a");
    await client.exec(`INSERT INTO bot_order_locks (user_id, owner_token, lease_expires_at, heartbeat_at)
        VALUES ('ann', gen_random_uuid(), now() + interval '1 minute', now())`);
    assert.match((await exit(50)).message, /Another order is still being sent/);
    assert.equal(sells.length, 0);
    assert.deepEqual(await targets(), ["a tracking -"]);
});

async function startBot() {
    const secret = encryptPolymarketCredential("test-only");
    await client.query(
        "INSERT INTO polymarket_credentials (user_id, api_key, secret, passphrase, private_key) VALUES ('ann', $1, $1, $1, $1)",
        [secret],
    );
    reports = captureReports();
    const prices = fakeMarketPrices({ fetchOrderBook: async () => ({ tickSize: 0.01 }) });
    handle = await startTrackedTradeBot("ann", "live");
    return prices;
}

test("the running bot does not sell while an exit is being sent, or after it", async () => {
    await track("a");
    const prices = await startBot();
    let finish = () => {};
    let started = () => {};
    const sending = new Promise<void>((resolve) => { started = resolve; });
    respond = () => {
        started();
        return new Promise((resolve) => { finish = () => resolve(filled()); });
    };
    const exiting = exit();
    await sending;
    await prices.bid("asset", "0.45");
    finish();
    assert.equal((await exiting).status, "success");
    await prices.bid("asset", "0.46");
    await handle?.stop();
    assert.equal(sells.length, 1);
    assert.deepEqual(await targets(), ["a closed exit-1"]);
});

test("stopping tracking removes the target, and the running bot no longer sells it", async () => {
    const id = await track("a");
    const prices = await startBot();
    assert.equal(await stopTrackingTrade("ann", id), true);
    await prices.bid("asset", "0.45");
    await handle?.stop();
    assert.equal(sells.length, 0);
    assert.deepEqual(await targets(), []);
    assert.equal(await stopTrackingTrade("ann", id), false);
    await track("a");
});

test("tracking cannot be stopped during a sale or by another user", async () => {
    const closing = await track("a", { status: "closing" });
    const open = await track("b");
    assert.equal(await stopTrackingTrade("ann", closing), false);
    assert.equal(await stopTrackingTrade("bob", open), false);
    assert.deepEqual(await targets(), ["a closing -", "b tracking -"]);
});

function trackPosition(buys: [string, string][], openOrders: string[] = [], targetProfitPercent = 10) {
    const reader = {
        getCurrentPositionSize: async () => held,
        listFilledBuys: async () => buys.map(([orderId, filledShares]) => ({
            orderId, filledShares, assetId: "asset", conditionId: "condition", outcome: "Yes", averagePrice: "0.4", lastFilledAt: "",
        })),
        listOpenOrders: async () => ({ orders: openOrders.map((id) => ({ id })), limitReached: false }),
    } as unknown as Parameters<typeof trackLivePosition>[0]["client"];
    return trackLivePosition({ privateKey: "test-only", client: reader }, {
        userId: "ann", assetId: "asset", conditionId: "condition", target: { exitProfitMode: "percentage", targetProfitPercent },
    });
}

test("tracking a real position sets a target on each untracked buy it still holds", async () => {
    await track("b");
    await track("d", { user: "bob" });
    held = 130;
    assert.equal(await trackPosition([["a", "50"], ["b", "50"], ["c", "100"], ["older", "70"]]), 2);
    const { rows } = await client.query<{ order_id: string; entry_shares: string }>(
        "SELECT order_id, entry_shares FROM tracked_trades WHERE user_id = 'ann' ORDER BY order_id",
    );
    assert.deepEqual(rows.map((row) => [row.order_id, Number(row.entry_shares)]), [["a", 50], ["b", 50], ["c", 30]]);
    assert.equal(await trackPosition([["a", "50"], ["b", "50"], ["c", "100"]]), 0);
});

test("a real position that cannot be tracked saves nothing and says why", async () => {
    assert.equal(await trackPosition([]), "no-buys");
    assert.equal(await trackPosition([["a", "100"]], ["a"]), "still-open");
    assert.equal(await trackPosition([["a", "100"]], [], 900), "above-maximum");
    held = 0;
    assert.equal(await trackPosition([["a", "100"]]), "not-held");
    assert.deepEqual(await targets(), []);
});
