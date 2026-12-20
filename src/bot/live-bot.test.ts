import "@/test/test-env";
import assert from "node:assert/strict";
import { afterEach, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { UserInputError } from "@polymarket/client";
import { createLiveExecutor } from "@/bot/executors/live";
import { startTrackedTradeBot, type TrackedTradeBotHandle } from "@/bot/tracked-trade-bot";
import { encryptPolymarketCredential } from "@/lib/polymarket-credentials-crypto";
import { PolyMarketSecure } from "@/services/polymarket-secure";
import { captureReports, fakeMarketPrices, useTestDatabase } from "@/test/bot-fakes";
import { createTestDatabase } from "@/test/test-database";

// Records what live selling does, with a fake Polymarket account. Nothing here can reach the real one.
type SellCall = { assetId: string; shares: number; minimumPrice: number };

let client: PGlite;
let prices: ReturnType<typeof fakeMarketPrices>;
let reports: ReturnType<typeof captureReports>;
let handle: TrackedTradeBotHandle | undefined;
let sells: SellCall[];
let heldShares: number;
let sellResponse: () => unknown;
let exitOrder: unknown;
let readBook: () => unknown;
let readBuys: () => [orderId: string, shares: string][];
let marketClosed: boolean;

before(async () => {
    const context = await createTestDatabase();
    client = context.client;
    useTestDatabase(context.database);
    Object.assign(PolyMarketSecure.prototype, {
        connect: async () => ({}),
        getCurrentPositionSize: async () => heldShares,
        listFilledBuys: async () => readBuys().map(([orderId, filledShares]) => ({ orderId, filledShares })),
        fetchOrder: async () => exitOrder,
        placeMarketSellOrder: async (_key: string, assetId: string, shares: number, minimumPrice: number) => {
            sells.push({ assetId, shares, minimumPrice });
            return sellResponse();
        },
    });
});

beforeEach(async () => {
    await client.exec(`TRUNCATE "user" CASCADE; INSERT INTO "user" (id, name, email) VALUES ('ann', 'ann', 'ann@example.com')`);
    const secret = encryptPolymarketCredential("test-only");
    await client.query(
        `INSERT INTO polymarket_credentials (user_id, api_key, secret, passphrase, private_key) VALUES ('ann', $1, $1, $1, $1)`,
        [secret],
    );
    sells = [];
    heldShares = 100;
    sellResponse = () => ({ ok: true, status: "matched", orderId: "exit-1" });
    exitOrder = undefined;
    readBook = () => ({ tickSize: 0.01 });
    readBuys = () => [["entry-1", "50"]];
    marketClosed = false;
    prices = fakeMarketPrices({
        fetchOrderBook: async () => readBook(),
        listMarkets: () => ({ firstPage: async () => ({ items: [{ conditionId: "condition", state: { closed: marketClosed } }] }) }),
    });
    reports = captureReports();
});

afterEach(async () => {
    await handle?.stop();
    handle = undefined;
    reports.restore();
});

async function addTrade(status = "tracking", exitOrderId: string | null = null, target = 0.44) {
    await client.query(
        `INSERT INTO tracked_trades (user_id, order_id, condition_id, asset_id, entry_price_per_share, entry_shares,
            exit_profit_mode, target_profit_price_per_share, status, exit_order_id)
         VALUES ('ann', 'entry-1', 'condition', 'asset', 0.40, 50, 'price_per_share', $3, $1, $2)`,
        [status, exitOrderId, target],
    );
}

async function trade() {
    const { rows } = await client.query<{ status: string; exit_order_id: string | null; closed: boolean }>(
        `SELECT status, exit_order_id, closed_at IS NOT NULL AS closed FROM tracked_trades`,
    );
    return rows[0];
}

async function orderLocks() {
    return (await client.query("SELECT * FROM bot_order_locks")).rows.length;
}

const start = async () => {
    handle = await startTrackedTradeBot("ann", "live");
};

test("a filled sell closes the trade at its target and releases the order lock", async () => {
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.deepEqual(sells, [{ assetId: "asset", shares: 50, minimumPrice: 0.44 }]);
    assert.deepEqual(await trade(), { status: "closed", exit_order_id: "exit-1", closed: true });
    assert.equal(await orderLocks(), 0);
});

test("it never sells more shares than are held", async () => {
    heldShares = 20;
    await addTrade();
    await start();
    await prices.bid("asset", "0.44");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.equal(sells[0].shares, 20);
});

test("a price below the target does nothing", async () => {
    await addTrade();
    await start();
    await prices.bid("asset", "0.4399");
    await handle?.stop();
    assert.equal(sells.length, 0);
    assert.equal((await trade()).status, "tracking");
});

test("a rejected sell stays open and is retried on a later price", async () => {
    sellResponse = () => ({ ok: false, code: "fok_not_filled", message: "no" });
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/was rejected \(fok_not_filled\)/);
    assert.deepEqual(await trade(), { status: "tracking", exit_order_id: null, closed: false });
    sellResponse = () => ({ ok: true, status: "matched", orderId: "exit-2" });
    await prices.bid("asset", "0.46");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.equal((await trade()).exit_order_id, "exit-2");
});

test("an accepted but unfilled sell stays open", async () => {
    sellResponse = () => ({ ok: true, status: "live", orderId: "resting" });
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/did not fill/);
    assert.deepEqual(await trade(), { status: "tracking", exit_order_id: null, closed: false });
});

test("an uncertain sell is held for review and never sent again", async () => {
    sellResponse = () => { throw new Error("connection lost"); };
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/outcome is uncertain/);
    await prices.bid("asset", "0.50");
    await handle?.stop();
    assert.equal(sells.length, 1);
    assert.deepEqual(await trade(), { status: "closing", exit_order_id: null, closed: false });
});

test("no shares means no sell, and the trade stays open", async () => {
    heldShares = 0;
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/no current shares were found/);
    assert.equal(sells.length, 0);
    assert.equal((await trade()).status, "tracking");
});

test("on start, a filled earlier sell is confirmed and closed", async () => {
    exitOrder = { assetId: "asset", side: "SELL", sizeMatched: "50", originalSize: "50" };
    await addTrade("closing", "exit-0");
    await start();
    assert.deepEqual(await trade(), { status: "closed", exit_order_id: "exit-0", closed: true });
    assert.equal(sells.length, 0);
});

test("on start, an unconfirmed earlier sell stays held for review", async () => {
    exitOrder = { assetId: "asset", side: "SELL", sizeMatched: "10", originalSize: "50" };
    await addTrade("closing", "exit-0");
    await start();
    await reports.waitFor(/could not be verified/);
    assert.equal((await trade()).status, "closing");
});

test("on start, an earlier sell without an order ID blocks that outcome", async () => {
    await addTrade("closing");
    await client.exec(`
        INSERT INTO tracked_trades (user_id, order_id, condition_id, asset_id, entry_price_per_share, entry_shares, exit_profit_mode, target_profit_price_per_share)
        VALUES ('ann', 'entry-2', 'condition', 'asset', 0.40, 50, 'price_per_share', 0.44)`);
    await start();
    await reports.waitFor(/no saved order ID/);
    await prices.bid("asset", "0.45");
    await handle?.stop();
    assert.equal(sells.length, 0);
});

test("a target between two price steps sells at the next step up", async () => {
    await addTrade("tracking", null, 0.319);
    await start();
    await prices.bid("asset", "0.32");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.deepEqual(sells, [{ assetId: "asset", shares: 50, minimumPrice: 0.32 }]);
    assert.equal((await trade()).status, "closed");
});

test("a target already on a finer step is sent unchanged", async () => {
    readBook = () => ({ tickSize: 0.001 });
    await addTrade("tracking", null, 0.319);
    await start();
    await prices.bid("asset", "0.32");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.equal(sells[0].minimumPrice, 0.319);
});

test("an order refused before it was sent goes back to tracking and is retried", async () => {
    sellResponse = () => { throw new UserInputError("bad price"); };
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/refused before it was sent/);
    assert.deepEqual(await trade(), { status: "tracking", exit_order_id: null, closed: false });
    sellResponse = () => ({ ok: true, status: "matched", orderId: "exit-2" });
    await prices.bid("asset", "0.46");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.equal((await trade()).exit_order_id, "exit-2");
});

test("an unreadable price step sends nothing and is retried", async () => {
    readBook = () => { throw new Error("offline"); };
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/Could not read this market's price step/);
    assert.equal(sells.length, 0);
    assert.equal((await trade()).status, "tracking");
    readBook = () => ({ tickSize: 0.01 });
    await prices.bid("asset", "0.46");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.equal(sells.length, 1);
});

test("a target with no valid price above it sends nothing", async () => {
    await addTrade("tracking", null, 0.995);
    await start();
    await prices.bid("asset", "0.999");
    await reports.waitFor(/no valid price at or above the target/);
    assert.equal(sells.length, 0);
    assert.equal((await trade()).status, "tracking");
});

async function addRebuy(target = 0.60) {
    await client.query(`INSERT INTO tracked_trades (user_id, order_id, condition_id, asset_id, entry_price_per_share, entry_shares, exit_profit_mode, target_profit_price_per_share)
        VALUES ('ann', 'entry-2', 'condition', 'asset', 0.50, 30, 'price_per_share', $1)`, [target]);
}

async function tradeStatuses() {
    const { rows } = await client.query<{ order_id: string; status: string }>("SELECT order_id, status FROM tracked_trades ORDER BY order_id");
    return rows.map((row) => `${row.order_id} ${row.status}`);
}

test("an old target never sells shares bought after its own were sold on Polymarket", async () => {
    heldShares = 30;
    readBuys = () => [["entry-2", "30"], ["entry-1", "50"]];
    await addTrade();
    await addRebuy();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/newer shares were left alone/);
    assert.equal(sells.length, 0);
    assert.deepEqual(await tradeStatuses(), ["entry-1 tracking", "entry-2 tracking"]);
    await prices.bid("asset", "0.60");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.deepEqual(sells, [{ assetId: "asset", shares: 30, minimumPrice: 0.6 }]);
    assert.deepEqual(await tradeStatuses(), ["entry-1 tracking", "entry-2 closed"]);
});

test("after a partial sale on Polymarket only what is left of that buy is sold", async () => {
    heldShares = 45;
    readBuys = () => [["entry-2", "30"], ["entry-1", "50"]];
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/closed after its take-profit order filled/);
    assert.equal(sells[0].shares, 15);
});

test("nothing is sold when the buys cannot be read or do not include this one", async () => {
    readBuys = () => { throw new Error("offline"); };
    await addTrade();
    await start();
    await prices.bid("asset", "0.45");
    await reports.waitFor(/Could not prepare the tracked-trade close/);
    readBuys = () => [];
    await prices.bid("asset", "0.46");
    await reports.waitFor(/did not return this trade's buy order/);
    assert.equal(sells.length, 0);
    assert.equal((await trade()).status, "tracking");
});

async function cleaner() {
    const { removeOutdated } = await createLiveExecutor("ann");
    return removeOutdated!;
}

test("a target is removed only after three checks in a row find its shares gone", async () => {
    await addTrade();
    const check = await cleaner();
    heldShares = 0;
    await check();
    await check();
    heldShares = 50;
    await check();
    heldShares = 0;
    await check();
    await check();
    readBuys = () => { throw new Error("offline"); };
    await check();
    readBuys = () => [["entry-1", "50"]];
    await check();
    await check();
    assert.deepEqual(await tradeStatuses(), ["entry-1 tracking"]);
    await check();
    assert.deepEqual(await tradeStatuses(), []);
    assert.equal(sells.length, 0);
});

test("cleanup removes an old target after a rebuy and keeps the new one", async () => {
    heldShares = 30;
    readBuys = () => [["entry-2", "30"], ["entry-1", "50"]];
    await addTrade();
    await addRebuy();
    const check = await cleaner();
    for (let index = 0; index < 4; index += 1) await check();
    assert.deepEqual(await tradeStatuses(), ["entry-2 tracking"]);
});

test("cleanup leaves targets alone during an unfinished sale or when their buy is not returned", async () => {
    await addTrade("closing");
    await addRebuy();
    heldShares = 0;
    readBuys = () => [["entry-2", "30"], ["entry-1", "50"]];
    const check = await cleaner();
    for (let index = 0; index < 4; index += 1) await check();
    assert.deepEqual(await tradeStatuses(), ["entry-1 closing", "entry-2 tracking"]);
    await client.exec("DELETE FROM tracked_trades WHERE order_id = 'entry-1'");
    readBuys = () => [];
    for (let index = 0; index < 4; index += 1) await check();
    assert.deepEqual(await tradeStatuses(), ["entry-2 tracking"]);
});

test("the running bot removes targets in a market that has ended, and stops checking when stopped", async (context) => {
    context.mock.timers.enable({ apis: ["setInterval"] });
    marketClosed = true;
    await addTrade();
    await start();
    for (let minute = 1; minute <= 3; minute += 1) {
        assert.deepEqual(await tradeStatuses(), ["entry-1 tracking"]);
        context.mock.timers.tick(60_000);
        // Lets this check finish before the next minute.
        for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    }
    await reports.waitFor(/its market has ended/);
    assert.deepEqual(await tradeStatuses(), []);
    await handle?.stop();
    await addTrade();
    for (let minute = 1; minute <= 4; minute += 1) {
        context.mock.timers.tick(60_000);
        await new Promise((resolve) => setImmediate(resolve));
    }
    assert.deepEqual(await tradeStatuses(), ["entry-1 tracking"]);
});
