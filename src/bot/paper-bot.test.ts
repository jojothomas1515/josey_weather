import "@/test/test-env";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import {
    claimBotLease,
    listBotsForUser,
    releaseBotLease,
    renewBotLease,
    requestBotStart,
    requestBotStop,
} from "@/bot/control";
import { startTrackedTradeBot, type TrackedTradeBotHandle } from "@/bot/tracked-trade-bot";
import { runBotWorker } from "@/bot/worker";
import { getPaperOverview, recordPaperBuy, trackPaperOrder, type PaperDatabase } from "@/lib/paper-account";
import { simulateBuy, toMicro } from "@/lib/paper-fill";
import { captureReports, fakeMarketPrices, useTestDatabase } from "@/test/bot-fakes";
import { createTestDatabase } from "@/test/test-database";

const BOT = "tracked-trades";
const fees = { rate: "0.01", exponent: 1 };

let client: PGlite;
let database: PaperDatabase;
let reports: ReturnType<typeof captureReports>;
let handle: TrackedTradeBotHandle | undefined;

before(async () => {
    const context = await createTestDatabase();
    client = context.client;
    database = context.database;
    useTestDatabase(database);
});

beforeEach(async () => {
    await client.exec(`TRUNCATE "user" CASCADE; INSERT INTO "user" (id, name, email) VALUES ('ann', 'ann', 'ann@example.com')`);
    reports = captureReports();
});

afterEach(async () => {
    await handle?.stop();
    handle = undefined;
    reports.restore();
});

function fakePaperMarket(bids: Array<{ price: string; size: string }>, trading: object = { feesEnabled: true, feeSchedule: fees }) {
    return fakeMarketPrices({
        fetchOrderBook: async () => ({ bids, asks: [] }),
        listMarkets: () => ({ firstPage: async () => ({ items: [{ conditionId: "condition", trading }] }) }),
    });
}

async function buyAndTrack() {
    const result = await recordPaperBuy(database, {
        userId: "ann", requestId: "buy-1", conditionId: "condition", assetId: "asset", outcome: "Yes", fees,
        fill: simulateBuy({ asks: [{ price: "0.30", size: "1000" }], usd: toMicro("30")!, fees })!,
    });
    if (result.kind !== "filled") throw new Error("The test buy did not fill.");
    await trackPaperOrder(database, "ann", result.order.id, { exitProfitMode: "price_per_share", targetProfitPricePerShare: 0.4 });
}

test("a paper bot sells at the target with fees and needs no Polymarket credentials", async () => {
    const prices = fakePaperMarket([{ price: "0.40", size: "500" }]);
    await buyAndTrack();
    handle = await startTrackedTradeBot("ann", "paper");
    await prices.bid("asset", "0.40");
    await reports.waitFor(/Paper trade closed/);
    const overview = await getPaperOverview(database, "ann");
    assert.equal(Number(overview.cash), 1009.55);
    assert.equal(overview.trackedTrades[0].status, "closed");
    assert.equal((await client.query("SELECT * FROM tracked_trades")).rows.length, 0);
});

test("a thin book or unknown fees leaves the paper trade open", async () => {
    await buyAndTrack();
    let prices = fakePaperMarket([{ price: "0.40", size: "5" }]);
    handle = await startTrackedTradeBot("ann", "paper");
    await prices.bid("asset", "0.40");
    await reports.waitFor(/Paper sell did not fill/);
    await handle.stop();

    prices = fakePaperMarket([{ price: "0.40", size: "500" }], { feesEnabled: true, feeSchedule: null });
    handle = await startTrackedTradeBot("ann", "paper");
    await prices.bid("asset", "0.40");
    await reports.waitFor(/fees are unknown/);
    assert.equal((await getPaperOverview(database, "ann")).trackedTrades[0].status, "tracking");
});

test("one user cannot run the bot in both modes at once", async () => {
    fakePaperMarket([]);
    handle = await startTrackedTradeBot("ann", "paper");
    assert.equal(await startTrackedTradeBot("ann", "paper"), handle);
    await assert.rejects(startTrackedTradeBot("ann", "live"), /other mode/);
});

test("a live start without credentials is refused", async () => {
    await assert.rejects(startTrackedTradeBot("ann", "live"), /has not connected Polymarket credentials/);
});

test("a start saves its mode, and a bot still active in the other mode refuses it", async () => {
    const status = async () => (await listBotsForUser("ann"))[0].status;
    assert.equal((await status()).mode, "paper");
    assert.equal(await requestBotStart("ann", BOT, "paper"), true);
    assert.equal(await requestBotStart("ann", BOT, "live"), false, "requested to run");

    assert.equal(await claimBotLease("ann", BOT, "worker"), "paper");
    await requestBotStop("ann", BOT);
    assert.equal(await requestBotStart("ann", BOT, "live"), false, "still leased");
    assert.deepEqual([(await status()).mode, (await status()).desiredState], ["paper", "stopped"]);
    assert.equal(await requestBotStart("ann", BOT, "paper"), true, "same mode can resume");
    await requestBotStop("ann", BOT);

    await releaseBotLease("ann", BOT, "worker");
    assert.equal(await requestBotStart("ann", BOT, "live"), true);
    assert.equal(await claimBotLease("ann", BOT, "worker"), "live");
    assert.equal(await requestBotStart("ann", BOT, "paper"), false, "running live");
    assert.equal((await status()).mode, "live");
});

test("two starts in different modes cannot both win", async () => {
    const results = await Promise.all([requestBotStart("ann", BOT, "paper"), requestBotStart("ann", BOT, "live")]);
    assert.deepEqual(results.toSorted(), [false, true]);
    assert.equal((await listBotsForUser("ann"))[0].status.mode, results[0] ? "paper" : "live");
});

test("the claim returns the saved mode, and a lease in another mode cannot be renewed", async () => {
    await requestBotStart("ann", BOT, "live");
    assert.equal(await claimBotLease("ann", BOT, "worker"), "live");
    assert.equal(await claimBotLease("ann", BOT, "other-worker"), null);
    assert.equal(await renewBotLease("ann", BOT, "worker", "paper"), false);
    assert.equal(await renewBotLease("ann", BOT, "worker", "live"), true);
});

test("the worker starts bots in the saved mode even while settlement keeps failing", async () => {
    await requestBotStart("ann", BOT, "paper");
    const controller = new AbortController();
    const started = new Promise<string>((resolve) => {
        void runBotWorker(controller.signal, {
            pollIntervalMs: 5,
            paperSettlementIntervalMs: 5,
            settlePaperPositions: async () => { throw new Error("offline"); },
            handlers: { [BOT]: { start: async (_userId, mode) => { resolve(mode); return { stop: async () => undefined }; } } },
        });
    });
    assert.equal(await started, "paper");
    await reports.waitFor(/Could not check paper positions/);
    controller.abort();
});

/** Follows imports from a file. `import type` is skipped because it does not exist at run time. */
function importedFiles(entry: string, includeDynamic: boolean): Set<string> {
    const seen = new Set<string>();
    const queue = [entry];
    const pattern = includeDynamic
        ? /(?:^|\n)\s*(?:import|export)(?!\s+type\b)[^;]*?from\s*["'](@\/[^"']+)["']|import\(\s*["'](@\/[^"']+)["']\s*\)|(?:^|\n)\s*import\s*["'](@\/[^"']+)["']/g
        : /(?:^|\n)\s*(?:import|export)(?!\s+type\b)[^;]*?from\s*["'](@\/[^"']+)["']|(?:^|\n)\s*import\s*["'](@\/[^"']+)["']/g;
    while (queue.length) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        for (const match of readFileSync(file, "utf8").matchAll(pattern)) {
            const target = (match[1] ?? match[2] ?? match[3]).slice(2);
            const found = [".ts", ".tsx", "/index.ts"].map((end) => join("src", target) + end).find(existsSync);
            if (found) queue.push(found);
        }
    }
    return seen;
}

const signingFiles = [join("src", "services", "polymarket-secure.ts"), join("src", "lib", "polymarket-account.ts")];

test("paper code never loads the signing client", () => {
    for (const entry of [
        "src/actions/paper.actions.ts", "src/bot/executors/paper.ts", "src/lib/paper-account.ts",
        "src/lib/paper-settlement.ts", "src/lib/paper-fill.ts", "src/lib/paper-market.ts",
    ]) {
        const files = importedFiles(entry, true);
        for (const file of signingFiles) assert.ok(!files.has(file), `${entry} reaches ${file}`);
    }
    // The shared bot reaches it only through the live executor's dynamic import.
    const sharedStatic = importedFiles("src/bot/tracked-trade-bot.ts", false);
    for (const file of signingFiles) assert.ok(!sharedStatic.has(file), `the shared bot always loads ${file}`);
    // Proves the check can find the signing client at all.
    assert.ok(importedFiles("src/bot/tracked-trade-bot.ts", true).has(signingFiles[0]));
});
