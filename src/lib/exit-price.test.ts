import assert from "node:assert/strict";
import { test } from "node:test";
import { priceToSellAll, sellableShares, sharesWantedAt } from "@/lib/exit-price";
import { checkPriceCents, roundUpToPriceStep } from "@/lib/limit-order";

const bids = [{ price: "0.10", size: "500" }, { price: "0.27", size: "60" }, { price: "0.29", size: "40" }];

test("shares round down to what Polymarket can sell", () => {
    assert.equal(sellableShares(10.019999), 10.01);
    assert.equal(sellableShares(0.29), 0.29);
    assert.equal(sellableShares(0.009), 0);
    assert.equal(sellableShares(Number.NaN), 0);
});

test("only buyers at the minimum or better are counted", () => {
    assert.equal(sharesWantedAt(bids, 0.29), 40);
    assert.equal(sharesWantedAt(bids, 0.28), 40);
    assert.equal(sharesWantedAt(bids, 0.27), 100);
    assert.equal(sharesWantedAt(bids, 0.3), 0);
});

test("the suggested minimum is the highest price that covers every share", () => {
    assert.equal(priceToSellAll(bids, 40), 0.29);
    assert.equal(priceToSellAll(bids, 100), 0.27);
    assert.equal(priceToSellAll(bids, 100.01), 0.1);
    assert.equal(priceToSellAll(bids, 601), null);
    assert.equal(priceToSellAll([], 1), null);
});

test("a minimum price must be on the market's step and inside its range", () => {
    assert.deepEqual(checkPriceCents(29, 0.01, "minimum price"), { ok: true, priceUnits: 2900, price: 0.29 });
    assert.deepEqual(checkPriceCents(31.9, 0.001, "minimum price"), { ok: true, priceUnits: 3190, price: 0.319 });
    assert.deepEqual(checkPriceCents(31.9, 0.01, "minimum price"), { ok: false, message: "The minimum price must be in steps of 1¢." });
    assert.equal(checkPriceCents(100, 0.01, "minimum price").ok, false);
    assert.equal(checkPriceCents(0, 0.01, "minimum price").ok, false);
    assert.equal(checkPriceCents(29, null, "minimum price").ok, false);
});

test("targets round up to the next valid price and never below", () => {
    assert.equal(roundUpToPriceStep(0.319, 0.01), 0.32);
    assert.equal(roundUpToPriceStep(0.29 * 1.1, 0.001), 0.319);
    assert.equal(roundUpToPriceStep(0.44, 0.01), 0.44);
    assert.equal(roundUpToPriceStep(0.1 + 0.2, 0.01), 0.3);
    assert.equal(roundUpToPriceStep(0.3001, 0.0025), 0.3025);
    assert.equal(roundUpToPriceStep(0.001, 0.01), 0.01);
    assert.equal(roundUpToPriceStep(0.995, 0.01), null);
    assert.equal(roundUpToPriceStep(0.5, null), null);
    assert.equal(roundUpToPriceStep(Number.NaN, 0.01), null);
});
