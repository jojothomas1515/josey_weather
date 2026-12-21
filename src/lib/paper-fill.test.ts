import assert from "node:assert/strict";
import { test } from "node:test";
import {
    averagePrice,
    bestBid,
    calculateTakerFee,
    fromMicro,
    parseUnits,
    resolveFeeTerms,
    sharesToUsd,
    simulateBuy,
    simulateSell,
    toMicro,
    type BookLevel,
    type SimulatedFill,
} from "@/lib/paper-fill";

const weather = { rate: "0.01", exponent: 1 };
const free = { rate: "0", exponent: 1 };
const usd = (value: string) => toMicro(value)!;
const price = (value: string) => parseUnits(value, 4)!;
const show = (fill: SimulatedFill | null) => fill && {
    shares: fromMicro(fill.shares), value: fromMicro(fill.value), fee: fromMicro(fill.fee),
};

test("the worked example: buy 100 at 30 cents, sell at 40 cents", () => {
    const buy = simulateBuy({ asks: [{ price: "0.30", size: "500" }], usd: usd("30"), fees: weather });
    assert.deepEqual(show(buy), { shares: "100", value: "30", fee: "0.21" });
    const sell = simulateSell({ bids: [{ price: "0.40", size: "500" }], shares: usd("100"), minimumPrice: 0.4, fees: weather });
    assert.deepEqual(show(sell), { shares: "100", value: "40", fee: "0.24" });
    assert.equal(fromMicro(sell!.value - sell!.fee - buy!.value - buy!.fee), "9.55");
});

test("the fee matches the published formula across prices, rates and exponents", () => {
    for (const rate of ["0.01", "0.05", "0.0175"]) {
        for (const exponent of [0, 0.5, 1, 2]) {
            for (let cents = 1; cents < 100; cents += 1) {
                const p = cents / 100;
                const expected = 250 * Number(rate) * (p * (1 - p)) ** exponent;
                const actual = Number(fromMicro(calculateTakerFee(usd("250"), price(String(p)), { rate, exponent })));
                assert.ok(Math.abs(actual - expected) <= 0.000005 + 1e-9, `${rate} ${exponent} ${p}`);
            }
        }
    }
});

test("fees round to five decimals, so a tiny fee becomes zero", () => {
    assert.equal(fromMicro(calculateTakerFee(usd("1.2345"), price("0.37"), weather)), "0.00288");
    assert.equal(fromMicro(calculateTakerFee(usd("0.01"), price("0.01"), weather)), "0");
});

test("fee terms are read per market and unknown terms are refused", () => {
    assert.deepEqual(resolveFeeTerms({ feesEnabled: false, feeSchedule: null }), free);
    assert.deepEqual(resolveFeeTerms({ feesEnabled: true, feeSchedule: { rate: "0.01", exponent: 1 } }), weather);
    assert.equal(resolveFeeTerms({ feesEnabled: true, feeSchedule: null }), null);
    assert.equal(resolveFeeTerms({ feesEnabled: null, feeSchedule: { rate: "0.01", exponent: 1 } }), null);
    assert.equal(resolveFeeTerms({}), null);
    assert.equal(resolveFeeTerms({ feesEnabled: true, feeSchedule: { rate: "-1", exponent: 1 } }), null);
    assert.equal(resolveFeeTerms({ feesEnabled: true, feeSchedule: { rate: "0.01", exponent: Number.NaN } }), null);
});

// Polymarket lists asks from the highest price down.
const asks: BookLevel[] = [{ price: "0.50", size: "100" }, { price: "0.31", size: "100" }, { price: "0.30", size: "10" }];

test("a buy walks the asks from the cheapest and charges a fee per level", () => {
    const fill = simulateBuy({ asks, usd: usd("6.1"), fees: weather });
    // 10 shares at 30 cents, then 10 at 31 cents.
    assert.deepEqual(show(fill), { shares: "20", value: "6.1", fee: "0.04239" });
    assert.equal(averagePrice(fill!), "0.305");
    assert.deepEqual(show(simulateBuy({ asks, usd: usd("6.1"), fees: free })), { shares: "20", value: "6.1", fee: "0" });
});

test("a buy that cannot fill completely does not fill at all", () => {
    assert.equal(simulateBuy({ asks, usd: usd("1000"), fees: weather }), null);
    assert.equal(simulateBuy({ asks: [], usd: usd("5"), fees: weather }), null);
    assert.equal(simulateBuy({ asks, usd: BigInt(0), fees: weather }), null);
});

test("orders under one dollar stop one cent above the best ask", () => {
    const thin = [{ price: "0.32", size: "100" }, { price: "0.31", size: "1" }, { price: "0.30", size: "1" }];
    assert.equal(show(simulateBuy({ asks: thin, usd: usd("0.61"), fees: free }))?.shares, "2");
    assert.equal(simulateBuy({ asks: thin, usd: usd("0.62"), fees: free }), null);
});

test("share amounts convert at the best ask", () => {
    assert.equal(fromMicro(sharesToUsd(asks, usd("20"))!), "6");
    assert.equal(sharesToUsd([], usd("20")), null);
});

test("a sell walks the bids from the highest and never goes below the target", () => {
    const bids = [{ price: "0.38", size: "100" }, { price: "0.40", size: "10" }, { price: "0.41", size: "10" }];
    assert.deepEqual(show(simulateSell({ bids, shares: usd("20"), minimumPrice: 0.4, fees: free })), { shares: "20", value: "8.1", fee: "0" });
    assert.equal(simulateSell({ bids, shares: usd("21"), minimumPrice: 0.4, fees: free }), null);
    // A target between prices is met only by the next price up.
    assert.equal(simulateSell({ bids, shares: usd("11"), minimumPrice: 0.405, fees: free }), null);
    // 0.4 * 1.1 is slightly above 0.44 in floating point and must still match a 44 cent bid.
    assert.ok(simulateSell({ bids: [{ price: "0.44", size: "5" }], shares: usd("5"), minimumPrice: 0.4 * 1.1, fees: free }));
});

test("malformed book levels are ignored", () => {
    const bad = [{ price: "abc", size: "5" }, { price: "0.5", size: "-1" }, { price: "1", size: "5" }, { price: "0", size: "5" }];
    assert.equal(simulateBuy({ asks: bad, usd: usd("1"), fees: free }), null);
    assert.equal(bestBid(bad), null);
    assert.equal(bestBid([{ price: "0.2", size: "1" }, { price: "0.3", size: "1" }]), 0.3);
});
