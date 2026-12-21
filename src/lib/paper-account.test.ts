import "@/test/test-env";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Market } from "@polymarket/client";
import { paperOrders } from "@/db/schema/paper";
import {
    closePaperTrade,
    exitPaperPosition,
    getPaperOverview,
    isBotSale,
    listTrackingPaperTrades,
    recordPaperBuy,
    resetPaperAccount,
    settlePaperPositions,
    stopTrackingPaperTrade,
    trackPaperOrder,
    trackPaperPosition,
    type PaperDatabase,
} from "@/lib/paper-account";
import { fromMicro, simulateBuy, toMicro } from "@/lib/paper-fill";
import { getResolvedPayouts } from "@/lib/paper-market";
import { settleResolvedPaperPositions } from "@/lib/paper-settlement";
import { createTestDatabase } from "@/test/test-database";

const fees = { rate: "0.01", exponent: 1 };
const asks = [{ price: "0.30", size: "100000" }];
const bids = [{ price: "0.40", size: "100000" }];
const market = { conditionId: "condition", assetId: "yes-token", outcome: "Yes" };

let sharedContext: ReturnType<typeof createTestDatabase> | undefined;

/** Starting Postgres is slow, so tests share one database and empty it first. */
async function setup() {
    const context = await (sharedContext ??= createTestDatabase());
    await context.client.exec('TRUNCATE "user" CASCADE');
    await context.addUser("ann");
    return context;
}

const buy = (database: PaperDatabase, requestId: string, usd = "30") => recordPaperBuy(database, {
    userId: "ann", requestId, ...market, fees, fill: simulateBuy({ asks, usd: toMicro(usd)!, fees })!,
});

const target = { exitProfitMode: "percentage", targetProfitPercent: 10 } as const;

async function buyAndTrack(database: PaperDatabase, requestId: string) {
    const result = await buy(database, requestId);
    assert.equal(result.kind, "filled");
    if (result.kind !== "filled") throw new Error("unreachable");
    assert.equal(await trackPaperOrder(database, "ann", result.order.id, target), "tracked");
    const trades = await listTrackingPaperTrades(database, "ann");
    return trades.find((trade) => trade.entryOrderId === result.order.id)!;
}

/** Cash must always equal the starting balance plus every recorded movement. */
async function assertCashMatchesHistory(database: PaperDatabase) {
    const overview = await getPaperOverview(database, "ann");
    let cash = toMicro(overview.startingBalance)!;
    for (const order of await database.select().from(paperOrders)) {
        const value = toMicro(order.value)!;
        const fee = toMicro(order.fee)!;
        cash += order.side === "buy" ? -(value + fee) : value - fee;
    }
    assert.equal(fromMicro(toMicro(overview.cash)!), fromMicro(cash));
    return overview;
}

test("buying and selling moves cash by the trade value and both fees", async () => {
    const { database } = await setup();
    const trade = await buyAndTrack(database, "one");
    assert.equal(Number((await getPaperOverview(database, "ann")).cash), 969.79);
    assert.equal(await closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids, fees }), "closed");
    const overview = await assertCashMatchesHistory(database);
    assert.equal(Number(overview.cash), 1009.55);
    assert.equal(Number(overview.realizedProfit), 9.55);
    assert.equal(Number(overview.feesPaid), 0.45);
    assert.equal(overview.positions.length, 0);
    assert.equal(overview.trackedTrades[0].status, "closed");
});

test("submitting the same request twice fills once", async () => {
    const { database } = await setup();
    const results = await Promise.all([buy(database, "same"), buy(database, "same")]);
    assert.deepEqual(results.map((result) => result.kind).sort(), ["duplicate", "filled"]);
    assert.equal((await assertCashMatchesHistory(database)).orders.length, 1);
});

test("two buys competing for the same cash cannot overspend", async () => {
    const { database } = await setup();
    const results = await Promise.all([buy(database, "a", "600"), buy(database, "b", "600")]);
    assert.deepEqual(results.map((result) => result.kind).sort(), ["filled", "insufficient-cash"]);
    assert.ok(Number((await assertCashMatchesHistory(database)).cash) >= 0);
});

test("the fee counts toward the cash needed", async () => {
    const { database } = await setup();
    assert.equal((await buy(database, "all", "1000")).kind, "insufficient-cash");
});

test("selling part of a position keeps the rest at its own cost", async () => {
    const { database } = await setup();
    const first = await buyAndTrack(database, "a");
    await buy(database, "b");
    assert.equal(await closePaperTrade(database, { userId: "ann", tradeId: first.id, minimumPrice: 0.33, bids, fees }), "closed");
    const overview = await assertCashMatchesHistory(database);
    assert.equal(Number(overview.positions[0].shares), 100);
    assert.equal(Number(overview.positions[0].cost), 30.21);
    assert.equal(Number(overview.realizedProfit), 9.55);
});

test("a thin book leaves the trade open and untouched", async () => {
    const { database } = await setup();
    const trade = await buyAndTrack(database, "one");
    const thin = [{ price: "0.40", size: "5" }];
    assert.equal(await closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids: thin, fees }), "not-filled");
    assert.equal((await listTrackingPaperTrades(database, "ann")).length, 1);
    assert.equal(Number((await assertCashMatchesHistory(database)).cash), 969.79);
});

test("closing the same trade twice sells once", async () => {
    const { database } = await setup();
    const trade = await buyAndTrack(database, "one");
    const close = () => closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids, fees });
    assert.deepEqual((await Promise.all([close(), close()])).sort(), ["closed", "gone"]);
    assert.equal(Number((await assertCashMatchesHistory(database)).cash), 1009.55);
});

test("a reset racing a bot sell never leaves money from the old account", async () => {
    const { database } = await setup();
    const trade = await buyAndTrack(database, "one");
    await Promise.all([
        resetPaperAccount(database, "ann", "500"),
        closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids, fees }),
    ]);
    const overview = await assertCashMatchesHistory(database);
    assert.equal(Number(overview.cash), 500);
    assert.deepEqual([overview.orders.length, overview.positions.length, overview.trackedTrades.length], [0, 0, 0]);
});

test("another user's order cannot be tracked", async () => {
    const { database, addUser } = await setup();
    await addUser("bob");
    const result = await buy(database, "one");
    if (result.kind !== "filled") throw new Error("unreachable");
    assert.equal(await trackPaperOrder(database, "bob", result.order.id, target), "not-held");
    assert.equal(await trackPaperOrder(database, "ann", result.order.id, target), "tracked");
    assert.equal(await trackPaperOrder(database, "ann", result.order.id, target), "already-tracked");
});

for (const [name, payout, cash] of [["winning", "1", 1069.79], ["losing", "0", 969.79], ["split", "0.5", 1019.79]] as const) {
    test(`a ${name} position settles once, without a fee`, async () => {
        const { database } = await setup();
        await buyAndTrack(database, "one");
        const settle = () => settlePaperPositions(database, "ann", "condition", new Map([["yes-token", payout]]));
        assert.deepEqual((await Promise.all([settle(), settle()])).sort(), [0, 1]);
        const overview = await assertCashMatchesHistory(database);
        assert.equal(Number(overview.cash), cash);
        assert.equal(Number(overview.feesPaid), 0.21);
        assert.equal(overview.trackedTrades[0].status, "closed");
    });
}

function resolvedMarket(overrides: { closed?: boolean; status?: string | null; yes?: string; no?: string } = {}) {
    return {
        conditionId: "condition",
        state: { closed: overrides.closed ?? true },
        resolution: { umaResolutionStatus: overrides.status === undefined ? "resolved" : overrides.status, resolutionStatus: null },
        outcomes: {
            yes: { tokenId: "yes-token", price: overrides.yes ?? "1" },
            no: { tokenId: "no-token", price: overrides.no ?? "0" },
        },
    } as unknown as Market;
}

test("a market pays out only once it has a final result", () => {
    assert.deepEqual([...getResolvedPayouts(resolvedMarket())!], [["yes-token", "1"], ["no-token", "0"]]);
    assert.equal(getResolvedPayouts(resolvedMarket({ closed: false })), null);
    assert.equal(getResolvedPayouts(resolvedMarket({ status: "proposed" })), null);
    assert.equal(getResolvedPayouts(resolvedMarket({ status: null })), null);
    assert.equal(getResolvedPayouts(resolvedMarket({ yes: "0.98", no: "0.02" })), null);
});

test("settlement pays resolved markets and leaves the others open", async () => {
    const { database } = await setup();
    await buy(database, "one");
    const settleWith = (result: Market) => settleResolvedPaperPositions(database, { getMarketsByConditionIds: async () => [result] });
    assert.equal(await settleWith(resolvedMarket({ status: "proposed" })), 0);
    assert.equal(await settleWith(resolvedMarket()), 1);
    assert.equal(await settleWith(resolvedMarket()), 0);
    assert.equal(Number((await assertCashMatchesHistory(database)).cash), 1069.79);
});

test("the migration keeps existing bots live and starts new ones in paper", async () => {
    const { client } = await createTestDatabase({
        beforePaperMode: async (old) => {
            await old.exec(`
                INSERT INTO "user" (id, name, email) VALUES ('old', 'old', 'old@example.com'), ('new', 'new', 'new@example.com');
                INSERT INTO bot_runtime (user_id, bot_type, desired_state) VALUES ('old', 'tracked-trades', 'running');
            `);
        },
    });
    await client.exec(`INSERT INTO bot_runtime (user_id, bot_type) VALUES ('new', 'tracked-trades')`);
    const { rows } = await client.query(`SELECT user_id, mode, desired_state FROM bot_runtime ORDER BY user_id`);
    assert.deepEqual(rows, [
        { user_id: "new", mode: "paper", desired_state: "stopped" },
        { user_id: "old", mode: "live", desired_state: "running" },
    ]);
});

const exit = (database: PaperDatabase, price = 0.405) =>
    exitPaperPosition(database, { userId: "ann", assetId: market.assetId, price, fees });

test("exiting sells the whole position at the market price and ends every target on it", async () => {
    const { database } = await setup();
    await buyAndTrack(database, "a");
    await buyAndTrack(database, "b");
    const order = await exit(database);
    // 200 shares at 40.5¢, less 200 × 0.01 × 0.405 × 0.595.
    assert.equal(Number(order?.shares), 200);
    assert.equal(Number(order?.value), 81);
    assert.equal(Number(order?.fee), 0.48195);
    assert.equal(Number(order?.averagePrice), 0.405);
    const overview = await assertCashMatchesHistory(database);
    assert.equal(Number(overview.cash), 1020.09805);
    assert.equal(Number(overview.realizedProfit), 20.09805);
    assert.equal(overview.positions.length, 0);
    assert.deepEqual(overview.trackedTrades.map((trade) => [trade.status, trade.exitOrderId]), [["closed", order?.id], ["closed", order?.id]]);
    assert.equal(isBotSale(order!), false);
});

test("clicking exit twice sells once", async () => {
    const { database } = await setup();
    await buyAndTrack(database, "a");
    const orders = await Promise.all([exit(database), exit(database)]);
    assert.equal(orders.filter(Boolean).length, 1);
    assert.equal((await assertCashMatchesHistory(database)).orders.length, 2);
});

test("an exit racing the bot sells once", async () => {
    const { database } = await setup();
    const trade = await buyAndTrack(database, "a");
    const [order, bot] = await Promise.all([
        exit(database),
        closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids, fees }),
    ]);
    assert.equal(Number(order !== null) + Number(bot === "closed"), 1);
    const overview = await assertCashMatchesHistory(database);
    assert.equal(overview.orders.filter((item) => item.side === "sell").length, 1);
    assert.equal(overview.trackedTrades[0].status, "closed");
    assert.equal(isBotSale(overview.orders.find((item) => item.side === "sell")!), bot === "closed");
});

test("an exit without a usable price sells nothing", async () => {
    const { database } = await setup();
    await buyAndTrack(database, "a");
    for (const price of [0, 1, Number.NaN]) assert.equal(await exit(database, price), null);
    const overview = await assertCashMatchesHistory(database);
    assert.equal(overview.positions.length, 1);
    assert.equal(overview.trackedTrades[0].status, "tracking");
});

test("stopping tracking keeps the shares, and the buy can be tracked again", async () => {
    const { database, addUser } = await setup();
    await addUser("bob");
    const trade = await buyAndTrack(database, "a");
    assert.equal(await stopTrackingPaperTrade(database, "bob", trade.id), false);
    assert.equal(await stopTrackingPaperTrade(database, "ann", trade.id), true);
    assert.equal(await stopTrackingPaperTrade(database, "ann", trade.id), false);
    assert.equal(await closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids, fees }), "gone");
    const overview = await assertCashMatchesHistory(database);
    assert.equal(overview.positions.length, 1);
    assert.equal(overview.trackedTrades.length, 0);
    assert.equal(await trackPaperOrder(database, "ann", trade.entryOrderId, target), "tracked");
});

const trackAll = (database: PaperDatabase, rule: Parameters<typeof trackPaperPosition>[3] = target, userId = "ann") =>
    trackPaperPosition(database, userId, market.assetId, rule);

test("tracking a position sets a target on each untracked buy it still holds", async () => {
    const { database, addUser } = await setup();
    await addUser("bob");
    assert.equal(await trackAll(database), "not-held");
    await buyAndTrack(database, "a");
    await buy(database, "b", "15");
    assert.equal(await trackAll(database, target, "bob"), "not-held");
    assert.equal(await trackAll(database), 1);
    assert.equal(await trackAll(database), 0);
    const trades = await listTrackingPaperTrades(database, "ann");
    assert.deepEqual(trades.map((trade) => Number(trade.entryShares)).sort(), [100, 50]);
});

test("tracking a position ignores buys from before it was sold and bought again", async () => {
    const { database } = await setup();
    await buy(database, "old");
    assert.ok(await exit(database));
    await buy(database, "new", "15");
    assert.equal(await trackAll(database), 1);
    assert.deepEqual((await listTrackingPaperTrades(database, "ann")).map((trade) => Number(trade.entryShares)), [50]);
});

test("a position target above $1 saves nothing, and a double click saves one", async () => {
    const { database } = await setup();
    await buy(database, "a");
    assert.equal(await trackAll(database, { exitProfitMode: "percentage", targetProfitPercent: 900 }), "above-maximum");
    assert.deepEqual((await Promise.all([trackAll(database), trackAll(database)])).sort(), [0, 1]);
    assert.equal((await listTrackingPaperTrades(database, "ann")).length, 1);
});
