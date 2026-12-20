import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteLimitOrder, suggestLimitPriceCents, type LimitOrderInput } from "@/lib/limit-order";

const base: LimitOrderInput = {
    limitPriceCents: 50, amountMode: "shares", amount: 10, tickSize: 0.01, minimumOrderSize: 5,
};
const quote = (overrides: Partial<LimitOrderInput>) => quoteLimitOrder({ ...base, ...overrides });

test("every valid price is accepted exactly for every tick size", () => {
    for (const tickSize of [0.1, 0.01, 0.005, 0.0025, 0.001, 0.0001]) {
        const tickUnits = Math.round(tickSize * 10_000);
        for (let units = tickUnits; units <= 10_000 - tickUnits; units += tickUnits) {
            // Parse the text a user would type, so floating-point input matches the form.
            const result = quote({ tickSize, limitPriceCents: Number(String(units / 100)) });
            assert.ok(result.ok, `${units / 100} cents at tick ${tickSize}`);
            assert.equal(result.price, Number((units / 10_000).toFixed(4)));
        }
    }
});

test("prices at or beyond the ends of the range are rejected", () => {
    for (const limitPriceCents of [-1, 0, 0.99, 99.01, 100, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.equal(quote({ limitPriceCents }).ok, false, String(limitPriceCents));
    }
});

test("off-tick prices are rejected rather than rounded", () => {
    assert.equal(quote({ limitPriceCents: 29.5 }).ok, false);
    assert.equal(quote({ limitPriceCents: 29.001 }).ok, false);
    assert.equal(quote({ limitPriceCents: 29.3, tickSize: 0.005 }).ok, false);
    assert.equal(quote({ limitPriceCents: 29.00001, tickSize: 0.0001 }).ok, false);
    assert.equal(quote({ limitPriceCents: 29.25, tickSize: 0.0025 }).ok, true);
});

test("USD converts to shares rounded down, never costing more than entered", () => {
    assert.deepEqual(quote({ amountMode: "usd", amount: 10, limitPriceCents: 29 }), { ok: true, price: 0.29, shares: 34.48, cost: 9.9992 });
    assert.deepEqual(quote({ amountMode: "usd", amount: 5.7, limitPriceCents: 57 }), { ok: true, price: 0.57, shares: 10, cost: 5.7 });
    for (let cents = 1; cents <= 99; cents += 1) {
        for (const amount of [1.1, 9.99, 33.33, 250]) {
            const result = quote({ amountMode: "usd", amount, limitPriceCents: cents, minimumOrderSize: null });
            assert.ok(result.ok);
            assert.ok(result.cost <= amount && amount - result.cost < cents / 100 / 100 + 1e-9);
        }
    }
});

test("share amounts round down to two decimals", () => {
    assert.deepEqual(quote({ amount: 10.019 }), { ok: true, price: 0.5, shares: 10.01, cost: 5.005 });
    assert.deepEqual(quote({ amount: 8.29 }), { ok: true, price: 0.5, shares: 8.29, cost: 4.145 });
});

test("minimum size and unusable amounts are enforced", () => {
    assert.equal(quote({ amount: 5 }).ok, true);
    assert.equal(quote({ amount: 4.99 }).ok, false);
    assert.equal(quote({ amount: 4.99, minimumOrderSize: null }).ok, true);
    for (const amount of [0, -1, 0.001, Number.NaN, 1e300]) {
        assert.equal(quote({ amount, minimumOrderSize: null }).ok, false, String(amount));
    }
});

test("a missing or invalid tick size blocks the order", () => {
    for (const tickSize of [null, 0, -0.01, 1, Number.NaN]) assert.equal(quote({ tickSize }).ok, false);
});

test("the suggested price is always a valid tick", () => {
    assert.equal(suggestLimitPriceCents(0.29, 0.01), "29");
    assert.equal(suggestLimitPriceCents(0.295, 0.01), "29");
    assert.equal(suggestLimitPriceCents(0.0005, 0.01), "1");
    assert.equal(suggestLimitPriceCents(1, 0.01), "99");
    assert.equal(suggestLimitPriceCents(Number.NaN, 0.01), "");
    assert.equal(suggestLimitPriceCents(0.5, null), "");
});
