import "@/test/test-env";
import assert from "node:assert/strict";
import { test } from "node:test";
import { trackedTrades } from "@/db/schema/tracked-trades";
import { claimBotLease, releaseBotLease, renewBotLease, requestBotStart, requestBotStop } from "@/bot/control";
import { createAccountUpdates, type AccountUpdate } from "@/lib/account-updates";
import { getAccountVersion } from "@/lib/account-version";
import {
    closePaperTrade,
    listTrackingPaperTrades,
    recordPaperBuy,
    resetPaperAccount,
    settlePaperPositions,
    trackPaperOrder,
} from "@/lib/paper-account";
import { simulateBuy, toMicro } from "@/lib/paper-fill";
import { useTestDatabase } from "@/test/bot-fakes";
import { createTestDatabase } from "@/test/test-database";

const BOT = "tracked-trades";
const fees = { rate: "0.01", exponent: 1 };
const timings = { versionMs: 5, groupMs: 20, followUpMs: 60, reconnectMs: 5, maxReconnectMs: 20, closeMs: 10 };

async function until(check: () => boolean, name: string) {
    for (const end = Date.now() + 5_000; !check();) {
        if (Date.now() > end) throw new Error(`Timed out: ${name}`);
        await new Promise((resolve) => setTimeout(resolve, 2));
    }
}

test("the version changes with everything the dashboard shows, and only then", async () => {
    const { client, database, addUser } = await createTestDatabase();
    useTestDatabase(database);
    await addUser("ann");
    await addUser("bob");
    let previous = await getAccountVersion(database, "ann");
    const expectVersion = async (change: "changes" | "stays", action: string, run: () => Promise<unknown>) => {
        await run();
        const next = await getAccountVersion(database, "ann");
        assert.equal(next !== previous, change === "changes", action);
        previous = next;
    };
    const buy = (userId: string, requestId: string) => recordPaperBuy(database, {
        userId, requestId, conditionId: "condition", assetId: "yes-token", outcome: "Yes", fees,
        fill: simulateBuy({ asks: [{ price: "0.30", size: "1000" }], usd: toMicro("30")!, fees })!,
    });

    let orderId = "";
    await expectVersion("stays", "nothing happened", async () => undefined);
    await expectVersion("changes", "paper buy", async () => {
        const result = await buy("ann", "one");
        if (result.kind === "filled") orderId = result.order.id;
    });
    await expectVersion("changes", "new target", () => trackPaperOrder(database, "ann", orderId, { exitProfitMode: "percentage", targetProfitPercent: 10 }));
    await expectVersion("changes", "paper bot sell", async () => {
        const [trade] = await listTrackingPaperTrades(database, "ann");
        assert.equal(await closePaperTrade(database, { userId: "ann", tradeId: trade.id, minimumPrice: 0.33, bids: [{ price: "0.40", size: "1000" }], fees }), "closed");
    });
    await buy("ann", "two");
    previous = await getAccountVersion(database, "ann");
    await expectVersion("changes", "losing settlement that pays nothing", () => settlePaperPositions(database, "ann", "condition", new Map([["yes-token", "0"]])));
    await expectVersion("changes", "reset", () => resetPaperAccount(database, "ann", "500"));
    await expectVersion("stays", "another user's trade", () => buy("bob", "three"));

    await expectVersion("changes", "bot start", () => requestBotStart("ann", BOT, "paper"));
    await expectVersion("changes", "worker claim", () => claimBotLease("ann", BOT, "worker"));
    await expectVersion("stays", "heartbeat", () => renewBotLease("ann", BOT, "worker", "paper"));
    await expectVersion("changes", "bot stop", () => requestBotStop("ann", BOT));
    await expectVersion("changes", "worker release", () => releaseBotLease("ann", BOT, "worker"));

    await expectVersion("changes", "live target", () => database.insert(trackedTrades).values({
        userId: "ann", orderId: "order", conditionId: "condition", assetId: "yes-token", entryPricePerShare: "0.3",
        entryShares: "10", exitProfitMode: "percentage", targetProfitPercent: "10",
    }));
    await expectVersion("changes", "live sale starting", () => database.update(trackedTrades).set({ status: "closing" }));
    await client.close();
});

function fakeStreams() {
    const opened: Array<{ userId: string; open: boolean; event: () => void; drop: () => void }> = [];
    const openStream = async (userId: string) => {
        let waiting = 0;
        let wake = () => {};
        const stream = {
            userId,
            open: true,
            event: () => { waiting += 1; wake(); },
            drop: () => { stream.open = false; wake(); },
        };
        opened.push(stream);
        return {
            close: async () => stream.drop(),
            async *[Symbol.asyncIterator]() {
                while (stream.open) {
                    if (waiting) {
                        waiting -= 1;
                        yield {};
                    } else {
                        await new Promise<void>((resolve) => { wake = resolve; });
                    }
                }
            },
        };
    };
    return { opened, openStream };
}

function watcher() {
    const updates: AccountUpdate[] = [];
    return {
        listener: (update: AccountUpdate) => { updates.push(update); },
        versions: () => updates.flatMap((update) => update.type === "version" ? [update.version] : []),
        changes: () => updates.filter((update) => update.type === "changed").length,
    };
}

test("tabs share one account stream, which closes after the last live tab", async () => {
    const { opened, openStream } = fakeStreams();
    let reads = 0;
    const updates = createAccountUpdates({ openStream, timings, readVersion: async () => { reads += 1; return "v1"; } });
    const [paper, first, second] = [watcher(), watcher(), watcher()];

    const leavePaper = updates.watch("ann", "paper", paper.listener);
    await until(() => paper.versions().length === 1, "version on joining");
    assert.equal(opened.length, 0, "paper opens no Polymarket connection");

    const leaveFirst = updates.watch("ann", "live", first.listener);
    const leaveSecond = updates.watch("ann", "live", second.listener);
    assert.deepEqual(second.versions(), ["v1"], "a later tab gets the version at once");
    await until(() => opened.length > 0, "stream");
    opened[0].event();
    opened[0].event();
    opened[0].event();
    await until(() => first.changes() === 2 && second.changes() === 2, "one grouped update and one follow-up");
    assert.deepEqual([paper.changes(), opened.length], [0, 1]);

    leaveFirst();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(opened[0].open, true, "still used by the second tab");
    leaveSecond();
    await until(() => !opened[0].open, "stream closes");
    leavePaper();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const readsAfterLeaving = reads;
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(reads, readsAfterLeaving, "database checks stop");
    assert.equal(opened.length, 1, "no reconnect after closing");
});

test("a dropped stream reconnects and reports a change, and users are kept apart", async () => {
    const { opened, openStream } = fakeStreams();
    const versions: Record<string, string> = { ann: "a1", bob: "b1" };
    const updates = createAccountUpdates({ openStream, timings, readVersion: async (userId) => versions[userId] });
    const [ann, bob] = [watcher(), watcher()];
    const leave = [updates.watch("ann", "live", ann.listener), updates.watch("bob", "live", bob.listener)];
    await until(() => opened.length === 2, "both streams");

    opened.find((stream) => stream.userId === "ann")!.drop();
    await until(() => opened.length === 3 && ann.changes() >= 1, "reconnect");
    versions.ann = "a2";
    await until(() => ann.versions().includes("a2"), "new version");
    assert.deepEqual([bob.versions(), bob.changes()], [["b1"], 0]);

    updates.restartStream("ann");
    await until(() => opened.length === 4, "new credentials reconnect");
    assert.equal(opened.filter((stream) => stream.userId === "ann" && stream.open).length, 1);
    leave.forEach((stop) => stop());
    await until(() => opened.every((stream) => !stream.open), "all closed");
});

test("failures are retried without stopping updates", async () => {
    let attempts = 0;
    let failing = true;
    const updates = createAccountUpdates({
        timings,
        openStream: async () => { attempts += 1; throw new Error("offline"); },
        readVersion: async () => { if (failing) throw new Error("offline"); return "v1"; },
    });
    const ann = watcher();
    const leave = updates.watch("ann", "live", ann.listener);
    await until(() => attempts >= 3, "stream retries");
    assert.deepEqual(ann.versions(), []);
    failing = false;
    await until(() => ann.versions().length === 1, "version after recovery");
    leave();
});
