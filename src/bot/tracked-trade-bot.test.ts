import assert from "node:assert/strict";
import { test } from "node:test";
import { getTakeProfitTarget } from "@/bot/tracked-trade-bot";

test("percentage take-profit target uses entry price and percent", () => {
    const target = getTakeProfitTarget(0.4, "percentage", 25, null);
    assert.equal(target, 0.5);
    assert.equal(0.4999 >= (target ?? Infinity), false);
    assert.equal(0.5 >= (target ?? Infinity), true);
});

test("per-share take-profit target is used directly", () => {
    const target = getTakeProfitTarget(0.4, "price_per_share", null, 0.62);
    assert.equal(target, 0.62);
    assert.equal(0.63 >= (target ?? Infinity), true);
});

test("invalid or out-of-market targets are rejected", () => {
    assert.equal(getTakeProfitTarget(0.4, "percentage", null, null), null);
    assert.equal(getTakeProfitTarget(0.95, "percentage", 10, null), null);
});
