'use client';

import { useActionState } from "react";
import { stopTrackingPaperTrade } from "@/actions/paper.actions";
import { stopTrackingPolymarketTrade, type TrackPolymarketTradeActionState } from "@/actions/tracked-trades.actions";
import styles from "@/app/dashboard/trades/Trades.module.css";

const initialState: TrackPolymarketTradeActionState = { status: "idle", message: "" };

/** Removes a take-profit target and keeps the shares. The buy can be tracked again from History. */
export default function StopTrackingButton({ tradeId, tradeLabel, mode }: {
    tradeId: string;
    tradeLabel: string;
    mode: "live" | "paper";
}) {
    const [state, action, pending] = useActionState(
        mode === "paper" ? stopTrackingPaperTrade : stopTrackingPolymarketTrade,
        initialState,
    );

    return <form action={action} className={styles.trackControl}>
        <input type="hidden" name="tradeId" value={tradeId} />
        <button type="submit" className={styles.secondaryButton} disabled={pending} aria-label={`Stop tracking ${tradeLabel}`}>
            {pending ? "Stopping…" : "Stop tracking"}
        </button>
        {state.message && <p className={state.status === "success" ? styles.successText : styles.errorText} role={state.status === "success" ? "status" : "alert"}>{state.message}</p>}
    </form>;
}
