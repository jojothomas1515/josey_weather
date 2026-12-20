'use client';

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { placePaperOrder, type PaperActionState } from "@/actions/paper.actions";
import { placePolymarketOrder, type PolymarketOrderActionState } from "@/actions/polymarket.actions";
import { quoteLimitOrder, suggestLimitPriceCents } from "@/lib/limit-order";
import type { FeeTerms } from "@/lib/paper-fill";
import publicClient from "@/services/polymarket";
import type { LimitOrderExpiry } from "@/validators/polymarket.validator";
import PaperOrderForm from "./PaperOrderForm";
import styles from "./Information.module.css";
import modalStyles from "./TradeModal.module.css";

type OutcomeName = "yes" | "no";
type Outcome = { name: OutcomeName; label: string; tokenId: string | null; price: string | null };

const expiryOptions: Array<{ value: LimitOrderExpiry; label: string }> = [
    { value: "gtc", label: "None" },
    { value: "1h", label: "1 hour" },
    { value: "24h", label: "24 hours" },
    { value: "7d", label: "7 days" },
];

const initialOrderState: PolymarketOrderActionState = { status: "idle", message: "" };
const initialPaperState: PaperActionState = { status: "idle", message: "" };

export function MarketTradeButtons({
    eventSlug,
    marketId,
    marketTitle,
    outcomes,
    tickSize,
    minimumOrderSize,
    feeTerms,
    hasApiCredentials,
    hasSignerKey,
}: {
    eventSlug: string;
    marketId: string;
    marketTitle: string;
    outcomes: Outcome[];
    tickSize: number | null;
    minimumOrderSize: number | null;
    feeTerms: FeeTerms | null;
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
            tickSize={tickSize}
            minimumOrderSize={minimumOrderSize}
            feeTerms={feeTerms}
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

/** A random UUID. crypto.randomUUID is missing on plain-HTTP addresses, such as a phone on the local network. */
function createRequestId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function TradeModal({
    eventSlug,
    marketId,
    marketTitle,
    outcome,
    tickSize,
    minimumOrderSize,
    feeTerms,
    needsSetup,
    onClose,
}: {
    eventSlug: string;
    marketId: string;
    marketTitle: string;
    outcome: Outcome;
    tickSize: number | null;
    minimumOrderSize: number | null;
    feeTerms: FeeTerms | null;
    needsSetup: boolean;
    onClose: () => void;
}) {
    const router = useRouter();
    const [account, setAccount] = useState<"live" | "paper">(needsSetup ? "paper" : "live");
    const [orderType, setOrderType] = useState<"market" | "limit">("market");
    const [limitPrice, setLimitPrice] = useState("");
    const [expiry, setExpiry] = useState<LimitOrderExpiry>("gtc");
    const [amountMode, setAmountMode] = useState<"usd" | "shares">("usd");
    const [amount, setAmount] = useState("");
    const [orderState, orderAction, pending] = useActionState(placePolymarketOrder, initialOrderState);
    // Retrying the same order reuses its ID, so a lost response cannot buy twice.
    const paperRequest = useRef<{ order: string; id: string } | null>(null);
    const [paperState, paperAction, paperPending] = useActionState(
        async (previousState: PaperActionState, formData: FormData): Promise<PaperActionState> => {
            const order = JSON.stringify([formData.get("assetId"), formData.get("amountMode"), formData.get("amount")]);
            if (paperRequest.current?.order !== order) paperRequest.current = { order, id: createRequestId() };
            formData.set("requestId", paperRequest.current.id);
            try {
                const result = await placePaperOrder(previousState, formData);
                if (result.status === "success") paperRequest.current = null;
                return result;
            } catch {
                return { status: "error", message: "The connection was lost. Submit the same order again; it cannot fill twice." };
            }
        },
        initialPaperState,
    );
    const isPaper = account === "paper";
    const busy = pending || paperPending;
    const price = outcome.price?.trim() ? Number(outcome.price) : Number.NaN;
    const amountValue = Number(amount);
    const estimatedUsd = amountValue > 0
        ? amountMode === "shares"
            ? Number.isFinite(price) ? amountValue * price : null
            : amountValue
        : null;
    const isLimit = orderType === "limit";
    const limitQuote = isLimit && limitPrice && amountValue > 0
        ? quoteLimitOrder({ limitPriceCents: Number(limitPrice), amountMode, amount: amountValue, tickSize, minimumOrderSize })
        : null;
    const setupRequired = needsSetup || orderState.status === "setup-required";

    function chooseLimit() {
        setOrderType("limit");
        if (!limitPrice) setLimitPrice(suggestLimitPriceCents(price, tickSize));
    }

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
        if (event.target === event.currentTarget && !busy) onClose();
    }}>
        <section className={modalStyles.modal} role="dialog" aria-modal="true" aria-labelledby="trade-title">
            {!isPaper && setupRequired && <div className={modalStyles.setupNotice}>
                <span>Polymarket credentials or signing key are not configured.</span>
                <Link href="/dashboard/settings">Open Polymarket settings</Link>
            </div>}
            <header className={modalStyles.modalHeader}>
                <div>
                    <p className={modalStyles.eyebrow}>{isPaper ? "Paper buy" : "Buy outcome"}</p>
                    <h2 id="trade-title">{outcome.label}</h2>
                    <p>{marketTitle}</p>
                </div>
                <button type="button" className={modalStyles.close} onClick={onClose} aria-label="Close order dialog" disabled={busy}>×</button>
            </header>
            <div className={`${modalStyles.amountModes} ${modalStyles.accountModes}`} role="group" aria-label="Account">
                <button type="button" disabled={busy} aria-pressed={!isPaper} className={isPaper ? "" : modalStyles.activeMode} onClick={() => setAccount("live")}>Live</button>
                <button type="button" disabled={busy} aria-pressed={isPaper} className={isPaper ? modalStyles.activeMode : ""} onClick={() => setAccount("paper")}>Paper</button>
            </div>
            <div className={modalStyles.quote}>
                <span>Current price</span>
                <strong>{formatPrice(outcome.price)} per share</strong>
            </div>
            {isPaper ? <PaperOrderForm
                marketId={marketId}
                outcome={outcome}
                fees={feeTerms}
                state={paperState}
                action={paperAction}
                pending={paperPending}
            /> : <form action={orderAction} className={modalStyles.form}>
                <input type="hidden" name="eventSlug" value={eventSlug} />
                <input type="hidden" name="marketId" value={marketId} />
                <input type="hidden" name="assetId" value={outcome.tokenId ?? ""} />
                <input type="hidden" name="outcome" value={outcome.name} />
                <input type="hidden" name="orderType" value={orderType} />
                <div className={modalStyles.amountModes} role="group" aria-label="Order type">
                    <button type="button" aria-pressed={!isLimit} className={isLimit ? "" : modalStyles.activeMode} onClick={() => setOrderType("market")}>Market</button>
                    <button type="button" aria-pressed={isLimit} className={isLimit ? modalStyles.activeMode : ""} onClick={chooseLimit}>Limit</button>
                </div>
                {isLimit && <>
                    <label htmlFor="trade-limit-price">Limit price (¢ per share)</label>
                    <input
                        id="trade-limit-price"
                        name="limitPriceCents"
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        inputMode="decimal"
                        value={limitPrice}
                        onChange={(event) => setLimitPrice(event.target.value)}
                        required
                    />
                    <span className={modalStyles.fieldLabel} id="trade-expiry-label">Expires after</span>
                    <input type="hidden" name="expiry" value={expiry} />
                    <div className={`${modalStyles.amountModes} ${modalStyles.expiryModes}`} role="group" aria-labelledby="trade-expiry-label">
                        {expiryOptions.map((option) => <button
                            key={option.value}
                            type="button"
                            aria-pressed={expiry === option.value}
                            className={expiry === option.value ? modalStyles.activeMode : ""}
                            onClick={() => setExpiry(option.value)}
                        >{option.label}</button>)}
                    </div>
                </>}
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
                {isLimit ? <>
                    <div className={modalStyles.estimate}>
                        <span>Shares</span>
                        <strong>{limitQuote?.ok ? limitQuote.shares.toLocaleString("en", { maximumFractionDigits: 2 }) : "—"}</strong>
                    </div>
                    <div className={modalStyles.estimate}>
                        <span>Maximum cost, before fees</span>
                        <strong>{limitQuote?.ok ? "$" + limitQuote.cost.toFixed(2) : "—"}</strong>
                    </div>
                    <div className={modalStyles.estimate}>
                        <span>Payout if {outcome.label} wins</span>
                        <strong>{limitQuote?.ok ? "$" + limitQuote.shares.toFixed(2) : "—"}</strong>
                    </div>
                    {limitQuote && !limitQuote.ok && <p className={modalStyles.error} role="alert">{limitQuote.message}</p>}
                    <p className={modalStyles.fokNote}>
                        At or above the current price, this may fill immediately. Unfilled shares stay open on the Trades page until they fill, {expiry === "gtc" ? "or you cancel" : "expire, or you cancel"}.
                    </p>
                </> : <>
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
                </>}
                {orderState.message && <p className={orderState.status === "error" || setupRequired ? modalStyles.error : modalStyles.success} role={setupRequired || orderState.status === "error" ? "alert" : "status"}>{orderState.message}</p>}
                <button className={modalStyles.submit} type="submit" disabled={pending || setupRequired || !amount || Number(amount) <= 0 || !outcome.tokenId || (isLimit && !limitQuote?.ok)}>
                    {pending ? "Placing order…" : isLimit ? "Place limit order" : "Buy " + outcome.label}
                </button>
            </form>}
        </section>
    </div>;
}
