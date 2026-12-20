import assert from "node:assert/strict";
import { test } from "node:test";
import { buysStillHeld, buysToTrack, openTargetShares, targetCoverage } from "@/lib/position-buys";

const buy = (id: string, shares: string, targetStatus?: string) => ({ id, shares, targetStatus });
const pick = (held: number, buys: ReturnType<typeof buy>[]) => buysToTrack(held, buys).map((item) => [item.buy.id, item.shares]);

test("every untracked buy behind the held shares is picked", () => {
    assert.deepEqual(pick(150, [buy("new", "50"), buy("old", "100")]), [["new", "50"], ["old", "100"]]);
    assert.deepEqual(pick(150, [buy("new", "50", "tracking"), buy("old", "100")]), [["old", "100"]]);
    assert.deepEqual(pick(150, [buy("new", "50", "closing"), buy("old", "100", "tracking")]), []);
});

test("buys whose shares were already sold are left out", () => {
    assert.deepEqual(pick(50, [buy("new", "50"), buy("sold", "100")]), [["new", "50"]]);
    assert.deepEqual(pick(100, [buy("sold by its target", "50", "closed"), buy("kept", "100")]), [["kept", "100"]]);
    assert.deepEqual(pick(0, [buy("sold", "100")]), []);
    assert.deepEqual(pick(50.005, [buy("new", "50"), buy("dust", "100")]), [["new", "50"]]);
});

test("a buy only partly held gets its remaining shares", () => {
    assert.deepEqual(pick(80, [buy("new", "50"), buy("old", "100")]), [["new", "50"], ["old", "30.000000"]]);
});

test("coverage compares open targets with the held shares", () => {
    const shares = openTargetShares([
        { assetId: "a", entryShares: "50", status: "tracking" },
        { assetId: "a", entryShares: "25", status: "closing" },
        { assetId: "a", entryShares: "99", status: "closed" },
    ]);
    assert.equal(shares.get("a"), 75);
    assert.equal(targetCoverage(100, 0), "none");
    assert.equal(targetCoverage(100, 75), "some");
    assert.equal(targetCoverage(75.001, 75), "all");
    assert.equal(targetCoverage(60, 75), "all");
});

test("buys still held include tracked ones, but not those an outside sale used up", () => {
    const left = (held: number) => buysStillHeld(held, [buy("new", "50"), buy("old", "100", "tracking")])
        .map((item) => [item.buy.id, Number(item.shares)]);
    assert.deepEqual(left(150), [["new", 50], ["old", 100]]);
    assert.deepEqual(left(80), [["new", 50], ["old", 30]]);
    assert.deepEqual(left(50), [["new", 50]]);
});
