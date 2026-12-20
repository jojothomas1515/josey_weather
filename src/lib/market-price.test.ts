import assert from "node:assert/strict";
import { test } from "node:test";
import { displayPrice, quoteUpdates } from "./market-price";

test("shows the midpoint, or the last trade when the spread is over 10 cents", () => {
    assert.equal(displayPrice({ bid: 0.25, ask: 0.35, lastTrade: 0.9 })?.toFixed(4), "0.3000");
    assert.equal(displayPrice({ bid: 0.2, ask: 0.5, lastTrade: 0.4 }), 0.4);
    assert.equal(displayPrice({ bid: 0.2, ask: 0.5, lastTrade: null }), null);
});

test("an empty side counts as the edge of the price range", () => {
    assert.equal(displayPrice({ bid: null, ask: 0.002, lastTrade: 0.3 }), 0.001);
    assert.equal(displayPrice({ bid: 0.998, ask: null, lastTrade: 0.3 }), 0.999);
    assert.equal(displayPrice({ bid: null, ask: null, lastTrade: null }), null);
});

test("a book gives its best levels in any order and clears an empty side", () => {
    assert.deepEqual(quoteUpdates({
        type: "book",
        payload: { assetId: "a", bids: [{ price: "0.1" }, { price: "0.3" }], asks: [{ price: "0.9" }, { price: "0.4" }], lastTradePrice: "0.35" },
    }), [{ assetId: "a", bid: 0.3, ask: 0.4, lastTrade: 0.35 }]);
    assert.deepEqual(quoteUpdates({ type: "book", payload: { assetId: "a", bids: [], asks: [], lastTradePrice: null } }),
        [{ assetId: "a", bid: null, ask: null }]);
});

test("a price change updates each outcome it names and ignores missing or invalid prices", () => {
    assert.deepEqual(quoteUpdates({
        type: "price_change",
        payload: { priceChanges: [{ assetId: "a", bestBid: "0", bestAsk: "0.001" }, { assetId: "b", bestBid: "0.999" }, { assetId: "c", bestBid: "", bestAsk: "abc" }] },
    }), [{ assetId: "a", bid: 0, ask: 0.001 }, { assetId: "b", bid: 0.999 }]);
    assert.deepEqual(quoteUpdates({ type: "last_trade_price", payload: { assetId: "a", price: "0.5" } }), [{ assetId: "a", lastTrade: 0.5 }]);
});
