export type MarketQuote = { bid: number | null; ask: number | null; lastTrade: number | null };

type QuoteUpdate = { assetId: string } & Partial<MarketQuote>;
type PriceText = string | number | null | undefined;

/** The parts of a Polymarket market stream event that carry prices. */
export type MarketPriceEvent =
    | { type: "book"; payload: { assetId: string; bids: ReadonlyArray<{ price: PriceText }>; asks: ReadonlyArray<{ price: PriceText }>; lastTradePrice?: PriceText } }
    | { type: "price_change"; payload: { priceChanges: ReadonlyArray<{ assetId: string; bestBid?: PriceText; bestAsk?: PriceText }> } }
    | { type: "last_trade_price"; payload: { assetId: string; price: PriceText } };

const MAX_MIDPOINT_SPREAD = 0.1;

function toPrice(value: PriceText): number | null {
    if (value == null || value === "") return null;
    const price = Number(value);
    return Number.isFinite(price) && price >= 0 && price <= 1 ? price : null;
}

/** Reads the quotes an event changes. Fields it says nothing about are left out. */
export function quoteUpdates(event: MarketPriceEvent): QuoteUpdate[] {
    if (event.type === "book") {
        const { assetId, bids, asks } = event.payload;
        const prices = (levels: typeof bids) => levels.flatMap(({ price }) => toPrice(price) ?? []);
        const lastTrade = toPrice(event.payload.lastTradePrice);
        return [{
            assetId,
            bid: bids.length ? Math.max(...prices(bids)) : null,
            ask: asks.length ? Math.min(...prices(asks)) : null,
            ...(lastTrade === null ? {} : { lastTrade }),
        }];
    }
    if (event.type === "price_change") {
        return event.payload.priceChanges.flatMap(({ assetId, bestBid, bestAsk }) => {
            const bid = toPrice(bestBid);
            const ask = toPrice(bestAsk);
            return bid === null && ask === null ? [] : [{
                assetId,
                ...(bid === null ? {} : { bid }),
                ...(ask === null ? {} : { ask }),
            }];
        });
    }
    const lastTrade = toPrice(event.payload.price);
    return lastTrade === null ? [] : [{ assetId: event.payload.assetId, lastTrade }];
}

/**
 * The price Polymarket displays: the midpoint of the best bid and ask, or the last trade when they are
 * more than 10¢ apart. Null when there is nothing to base a price on.
 */
export function displayPrice({ bid, ask, lastTrade }: MarketQuote): number | null {
    if (bid === null && ask === null) return lastTrade;
    const low = bid ?? 0;
    const high = ask ?? 1;
    return high - low > MAX_MIDPOINT_SPREAD + 1e-9 ? lastTrade : (low + high) / 2;
}
