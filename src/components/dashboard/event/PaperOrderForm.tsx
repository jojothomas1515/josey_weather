'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import type { PaperActionState } from "@/actions/paper.actions";
import {
    averagePrice,
    fromMicro,
    sharesToUsd,
    simulateBuy,
    toMicro,
    type BookLevel,
    type FeeTerms,
} from "@/lib/paper-fill";
import publicClient from "@/services/polymarket";
import modalStyles from "./TradeModal.module.css";

const BOOK_REFRESH_MS = 5_000;

function estimateFill(asks: BookLevel[] | null, amountMode: "usd" | "shares", amount: string, fees: FeeTerms | null) {
    const units = toMicro(amount);
    if (!asks || !fees || !units) return null;
    const usd = amountMode === "shares" ? sharesToUsd(asks, units) : units;
    return usd === null ? null : simulateBuy({ asks, usd, fees });
}

export default function PaperOrderForm({ marketId, outcome, fees, state, action, pending }: {
    marketId: string;
    outcome: { name: "yes" | "no"; label: string; tokenId: string | null };
    /** Null when the market's fees are unknown, in which case paper orders are refused. */
    fees: FeeTerms | null;
    state: PaperActionState;
    action: (formData: FormData) => void;
    pending: boolean;
}) {
    const [amountMode, setAmountMode] = useState<"usd" | "shares">("usd");
    const [amount, setAmount] = useState("");
    const [asks, setAsks] = useState<BookLevel[] | null>(null);
    const { tokenId } = outcome;

    useEffect(() => {
        if (!tokenId) return;
        let active = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const load = async (assetId: string) => {
            const book = await publicClient.getOrderBook(assetId).catch(() => null);
            if (!active) return;
            setAsks(book?.asks ?? null);
            timer = setTimeout(() => void load(assetId), BOOK_REFRESH_MS);
        };
        void load(tokenId);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [tokenId]);

    const fill = estimateFill(asks, amountMode, amount, fees);
    const hasAmount = Number(amount) > 0;
    const money = (units: bigint, digits = 2) => "$" + Number(fromMicro(units)).toFixed(digits);

    return <form action={action} className={modalStyles.form}>
        <p className={modalStyles.paperBanner}>Paper trading · No real money is used and nothing is sent to Polymarket.</p>
        <input type="hidden" name="marketId" value={marketId} />
        <input type="hidden" name="assetId" value={tokenId ?? ""} />
        <input type="hidden" name="outcome" value={outcome.name} />
        <input type="hidden" name="amountMode" value={amountMode} />
        <div className={modalStyles.amountModes} role="group" aria-label="Order type">
            <button type="button" aria-pressed="true" className={modalStyles.activeMode}>Market</button>
            <button type="button" aria-pressed="false" aria-describedby="paper-limit-note" disabled>Limit</button>
        </div>
        <p className={modalStyles.fokNote} id="paper-limit-note">Limit orders are only available live.</p>
        <div className={modalStyles.amountModes} role="group" aria-label="Order size unit">
            <button type="button" aria-pressed={amountMode === "usd"} className={amountMode === "usd" ? modalStyles.activeMode : ""} onClick={() => setAmountMode("usd")}>USD amount</button>
            <button type="button" aria-pressed={amountMode === "shares"} className={amountMode === "shares" ? modalStyles.activeMode : ""} onClick={() => setAmountMode("shares")}>Shares</button>
        </div>
        <label htmlFor="paper-amount">{amountMode === "usd" ? "Amount in USD, before fees" : "Number of shares"}</label>
        <input
            id="paper-amount"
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
        <div className={modalStyles.estimate}><span>Estimated shares</span><strong>{fill ? Number(fromMicro(fill.shares)).toLocaleString("en", { maximumFractionDigits: 2 }) : "—"}</strong></div>
        <div className={modalStyles.estimate}><span>Estimated average price</span><strong>{fill ? (Number(averagePrice(fill)) * 100).toFixed(2) + "¢" : "—"}</strong></div>
        <div className={modalStyles.estimate}><span>Estimated Polymarket fee</span><strong>{fill ? money(fill.fee, 5) : "—"}</strong></div>
        <div className={modalStyles.estimate}><span>Estimated total cost</span><strong>{fill ? money(fill.value + fill.fee) : "—"}</strong></div>
        {!fees && <p className={modalStyles.error} role="alert">This market&apos;s fees are unavailable, so it cannot be traded on paper right now.</p>}
        {fees && hasAmount && asks && !fill && <p className={modalStyles.error} role="alert">There are not enough shares for sale to fill this whole order.</p>}
        <p className={modalStyles.fokNote}>
            Fills completely at the prices available when you submit, or not at all. Paper orders do not use up real
            liquidity, and delays and rebates are not simulated, so live results can be worse.
        </p>
        {state.message && <p className={state.status === "success" ? modalStyles.success : modalStyles.error} role={state.status === "success" ? "status" : "alert"}>
            {state.message}{state.status === "success" && <> <Link href="/dashboard/trades?view=paper">View paper trades</Link></>}
        </p>}
        <button className={modalStyles.submit} type="submit" disabled={pending || !hasAmount || !tokenId || !fees}>
            {pending ? "Filling paper order…" : "Paper buy " + outcome.label}
        </button>
    </form>;
}
