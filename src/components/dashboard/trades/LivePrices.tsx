'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { displayPrice, quoteUpdates, type MarketQuote } from "@/lib/market-price";
import publicClient from "@/services/polymarket";

type LivePricesValue = { prices: Readonly<Record<string, number>>; connected: boolean };
type Subscription = Awaited<ReturnType<typeof publicClient.client.subscribe>>;

const RECONNECT_MS = 3_000;
const LivePricesContext = createContext<LivePricesValue>({ prices: {}, connected: false });

/** Streams public market prices for these outcomes over one shared connection, and reconnects if it drops. */
export function LivePricesProvider({ assetIds, children }: { assetIds: string[]; children: ReactNode }) {
    const [prices, setPrices] = useState<Record<string, number>>({});
    const [connected, setConnected] = useState(false);
    const assetKey = [...new Set(assetIds)].sort().join(",");

    useEffect(() => {
        if (!assetKey) return;
        const ids = assetKey.split(",");
        let active = true;
        let stream: Subscription | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;

        async function connect() {
            const quotes = new Map<string, MarketQuote>();
            try {
                const subscription = await publicClient.client.subscribe([{ topic: "market", assetIds: ids }]);
                if (!active) {
                    await subscription.close();
                    return;
                }
                stream = subscription;
                setConnected(true);
                for await (const event of subscription) {
                    if (!active) return;
                    if (event.type !== "book" && event.type !== "price_change" && event.type !== "last_trade_price") continue;
                    const changed: Record<string, number> = {};
                    for (const { assetId, ...update } of quoteUpdates(event)) {
                        const quote = { bid: null, ask: null, lastTrade: null, ...quotes.get(assetId), ...update };
                        quotes.set(assetId, quote);
                        const price = displayPrice(quote);
                        if (price !== null) changed[assetId] = price;
                    }
                    setPrices((current) => Object.entries(changed).some(([id, price]) => current[id] !== price)
                        ? { ...current, ...changed }
                        : current);
                }
            } catch {
                // Keep showing the last known prices until the connection is back.
            }
            if (!active) return;
            stream = undefined;
            setConnected(false);
            timer = setTimeout(() => void connect(), RECONNECT_MS);
        }

        void connect();
        return () => {
            active = false;
            clearTimeout(timer);
            setConnected(false);
            void stream?.close().catch(() => undefined);
        };
    }, [assetKey]);

    const value = useMemo(() => ({ prices, connected }), [prices, connected]);
    return <LivePricesContext value={value}>{children}</LivePricesContext>;
}

export function useLivePrices(): LivePricesValue {
    return useContext(LivePricesContext);
}
