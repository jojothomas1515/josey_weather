'use client';

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { placePolymarketOrder, type PolymarketOrderActionState } from "@/actions/polymarket.actions";
import publicClient from "@/services/polymarket";
import styles from "./Information.module.css";
import modalStyles from "./TradeModal.module.css";

type OutcomeName = "yes" | "no";
type Outcome = { name: OutcomeName; label: string; tokenId: string | null; price: string | null };

const initialOrderState: PolymarketOrderActionState = { status: "idle", message: "" };

export function MarketTradeButtons({
    eventSlug,
    marketId,
    marketTitle,
    outcomes,
    hasApiCredentials,
    hasSignerKey,
}: {
    eventSlug: string;
    marketId: string;
    marketTitle: string;
    outcomes: Outcome[];
    hasApiCredentials: boolean;
    hasSignerKey: boolean;
}) {
    const [selectedOutcome, setSelectedOutcome] = useState<Outcome | null>(null);
    const [livePrices, setLivePrices] = useState<Record<string, string>>({});
    const assetIds = useMemo(
        () => outcomes.flatMap((outcome) => outcome.tokenId ? [outcome.tokenId] : []),
        [outcomes],
    );
    const needsSetup = !hasApiCredentials || !hasSignerKey;

    useEffect(() => {
        if (!assetIds.length) return;

        let active = true;
        let stream: Awaited<ReturnType<typeof publicClient.client.subscribe>> | undefined;

        async function subscribeToPrices() {
            try {
                const subscription = await publicClient.client.subscribe([
                    { topic: "market", assetIds },
                ]);
                stream = subscription;
                if (!active) {
                    await subscription.close();
                    return;
                }

                for await (const event of subscription) {
                    if (!active) break;

                    if (event.type === "book") {
                        const asks = event.payload.asks
                            .map((level) => Number(level.price))
                            .filter(Number.isFinite);
                        const bestAsk = asks.length ? Math.min(...asks) : undefined;
                        const lastTradePrice = event.payload.lastTradePrice == null
                            ? Number.NaN
                            : Number(event.payload.lastTradePrice);
                        const price = bestAsk ?? (Number.isFinite(lastTradePrice) ? lastTradePrice : undefined);
                        if (price !== undefined) {
                            setLivePrices((current) => ({ ...current, [event.payload.assetId]: String(price) }));
                        }
                    } else if (event.type === "price_change") {
                        const updates = event.payload.priceChanges.reduce<Record<string, string>>((result, change) => {
                            const bestAsk = Number(change.bestAsk);
                            if (Number.isFinite(bestAsk) && bestAsk > 0) result[change.assetId] = String(bestAsk);
                            return result;
                        }, {});
                        if (Object.keys(updates).length) setLivePrices((current) => ({ ...current, ...updates }));
                    } else if (event.type === "last_trade_price") {
                        const price = Number(event.payload.price);
                        if (Number.isFinite(price)) {
                            setLivePrices((current) => current[event.payload.assetId]
                                ? current
                                : { ...current, [event.payload.assetId]: String(price) });
                        }
                    }
                }
            } catch {
                // Keep the server-rendered market prices available if the live feed is unavailable.
            }
        }

        void subscribeToPrices();
        return () => {
            active = false;
            if (stream) void stream.close().catch(() => undefined);
        };
    }, [assetIds]);

    const displayedOutcomes = outcomes.map((outcome) => ({
        ...outcome,
        price: outcome.tokenId ? livePrices[outcome.tokenId] ?? outcome.price : outcome.price,
    }));

    return <>
        <div className={styles.outcomes}>
            {displayedOutcomes.map((outcome) => (
                <button
                    className={styles.outcome + " " + (styles[outcome.name] ?? "")}
                    key={outcome.name}
                    type="button"
                    disabled={!outcome.tokenId}
                    onClick={() => setSelectedOutcome(outcome)}
                    aria-label={"Buy " + outcome.label + " for " + marketTitle + " at " + formatPrice(outcome.price)}
                >
                    <span>{outcome.label}</span>
                    <strong>{formatPrice(outcome.price)}</strong>
                </button>
            ))}
        </div>
        {selectedOutcome && <TradeModal
            eventSlug={eventSlug}
            marketId={marketId}
            marketTitle={marketTitle}
            outcome={{
                ...selectedOutcome,
                price: selectedOutcome.tokenId ? livePrices[selectedOutcome.tokenId] ?? selectedOutcome.price : selectedOutcome.price,
            }}
            needsSetup={needsSetup}
            onClose={() => setSelectedOutcome(null)}
        />}
    </>;
}

function formatPrice(price: string | null) {
    if (price === null || !price.trim()) return "Price unavailable";
    const value = Number(price);
    return Number.isFinite(value) ? (value * 100).toFixed(2) + "¢" : "Price unavailable";
}

function TradeModal({
    eventSlug,
    marketId,
    marketTitle,
    outcome,
    needsSetup,
    onClose,
}: {
    eventSlug: string;
    marketId: string;
    marketTitle: string;
    outcome: Outcome;
    needsSetup: boolean;
    onClose: () => void;
}) {
    const router = useRouter();
    const [amountMode, setAmountMode] = useState<"usd" | "shares">("usd");
    const [amount, setAmount] = useState("");
    const [orderState, orderAction, pending] = useActionState(placePolymarketOrder, initialOrderState);
    const price = outcome.price?.trim() ? Number(outcome.price) : Number.NaN;
    const amountValue = Number(amount);
    const estimatedUsd = amountValue > 0
        ? amountMode === "shares"
            ? Number.isFinite(price) ? amountValue * price : null
            : amountValue
        : null;
    const setupRequired = needsSetup || orderState.status === "setup-required";

    useEffect(() => {
        if (orderState.status === "success") router.refresh();
    }, [orderState.status, router]);

    useEffect(() => {
        function closeOnEscape(event: KeyboardEvent) {
            if (event.key === "Escape") onClose();
        }
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [onClose]);

    return <div className={modalStyles.backdrop} onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
    }}>
        <section className={modalStyles.modal} role="dialog" aria-modal="true" aria-labelledby="trade-title">
            {setupRequired && <div className={modalStyles.setupNotice}>
                <span>Polymarket credentials or signing key are not configured.</span>
                <Link href="/dashboard/settings">Open Polymarket settings</Link>
            </div>}
            <header className={modalStyles.modalHeader}>
                <div>
                    <p className={modalStyles.eyebrow}>Buy outcome</p>
                    <h2 id="trade-title">{outcome.label}</h2>
                    <p>{marketTitle}</p>
                </div>
                <button type="button" className={modalStyles.close} onClick={onClose} aria-label="Close order dialog" disabled={pending}>×</button>
            </header>
            <div className={modalStyles.quote}>
                <span>Current price</span>
                <strong>{formatPrice(outcome.price)} per share</strong>
            </div>
            <form action={orderAction} className={modalStyles.form}>
                <input type="hidden" name="eventSlug" value={eventSlug} />
                <input type="hidden" name="marketId" value={marketId} />
                <input type="hidden" name="assetId" value={outcome.tokenId ?? ""} />
                <input type="hidden" name="outcome" value={outcome.name} />
                <div className={modalStyles.amountModes} role="group" aria-label="Order size unit">
                    <button type="button" aria-pressed={amountMode === "usd"} className={amountMode === "usd" ? modalStyles.activeMode : ""} onClick={() => setAmountMode("usd")}>USD amount</button>
                    <button type="button" aria-pressed={amountMode === "shares"} className={amountMode === "shares" ? modalStyles.activeMode : ""} onClick={() => setAmountMode("shares")}>Shares</button>
                </div>
                <input type="hidden" name="amountMode" value={amountMode} />
                <label htmlFor="trade-amount">{amountMode === "usd" ? "Amount in USD" : "Number of shares"}</label>
                <input
                    id="trade-amount"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="any"
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    placeholder={amountMode === "usd" ? "10.00" : "10"}
                    required
                />
                <div className={modalStyles.estimate}>
                    <span>Estimated order value</span>
                    <strong>{estimatedUsd === null
                        ? amountValue > 0 ? "Current quote unavailable" : "—"
                        : "$" + estimatedUsd.toFixed(2)}</strong>
                </div>
                <p className={modalStyles.fokNote}>
                    {estimatedUsd !== null
                        ? estimatedUsd < 1
                            ? "Marketable limit order · Fill or Kill with a one-cent price cap."
                            : "Market order · Fill or Kill. The order fills fully at the available price or is canceled."
                        : "Order type is based on the estimated USD order value."}
                </p>
                {orderState.message && <p className={orderState.status === "error" || setupRequired ? modalStyles.error : modalStyles.success} role={setupRequired || orderState.status === "error" ? "alert" : "status"}>{orderState.message}</p>}
                <button className={modalStyles.submit} type="submit" disabled={pending || setupRequired || !amount || Number(amount) <= 0 || !outcome.tokenId}>
                    {pending ? "Placing order…" : "Buy " + outcome.label}
                </button>
            </form>
        </section>
    </div>;
}
