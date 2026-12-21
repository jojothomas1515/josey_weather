'use client';

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { trackPaperPosition, trackPaperTrade } from "@/actions/paper.actions";
import {
    trackPolymarketPosition,
    trackPolymarketTrade,
    type TrackPolymarketTradeActionState,
} from "@/actions/tracked-trades.actions";
import styles from "@/app/dashboard/trades/Trades.module.css";

const initialState: TrackPolymarketTradeActionState = { status: "idle", message: "" };

/** `source` is one buy order, or an open position to set a target on all of its untracked buys. */
export type TrackSource = { orderId: string } | { assetId: string; label: string; partlyTracked: boolean };

export default function TrackPolymarketTradeButton({ source, alreadyTracked, mode = "live" }: {
    source: TrackSource;
    mode?: "live" | "paper";
    alreadyTracked: boolean;
}) {
    const position = "assetId" in source ? source : null;
    const sourceId = "assetId" in source ? source.assetId : source.orderId;
    const buttonText = position?.partlyTracked ? "Track remaining shares" : "Track for take profit";
    const save = position
        ? mode === "paper" ? trackPaperPosition : trackPolymarketPosition
        : mode === "paper" ? trackPaperTrade : trackPolymarketTrade;
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [exitProfitMode, setExitProfitMode] = useState<"percentage" | "price_per_share">("percentage");
    const [state, action, pending] = useActionState(
        async (previousState: TrackPolymarketTradeActionState, formData: FormData) => {
            const result = await save(previousState, formData);
            if (result.status === "success") {
                setIsOpen(false);
                router.refresh();
            }
            return result;
        },
        initialState,
    );

    useEffect(() => {
        if (!isOpen) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !pending) setIsOpen(false);
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [isOpen, pending]);

    if (alreadyTracked) return <span className={styles.trackedLabel}>Target saved</span>;

    return <div className={styles.trackControl}>
        <button
            className={position ? styles.secondaryButton : styles.trackButton}
            type="button"
            onClick={() => setIsOpen(true)}
            aria-label={position ? `${buttonText}: ${position.label}` : undefined}
        >
            {buttonText}
        </button>
        {isOpen && <div className={styles.modalBackdrop} onMouseDown={(event) => {
            if (event.target === event.currentTarget && !pending) setIsOpen(false);
        }}>
        <section className={styles.trackModal} role="dialog" aria-modal="true" aria-labelledby={`track-title-${sourceId}`}>
            <div className={styles.modalHeading}>
                <div><p className={styles.modalEyebrow}>{mode === "paper" ? "Paper take profit" : "Automated take profit"}</p><h2 id={`track-title-${sourceId}`}>{position ? `Track ${position.label}` : "Track this filled order"}</h2></div>
                <button className={styles.modalClose} type="button" onClick={() => setIsOpen(false)} disabled={pending} aria-label="Close dialog">×</button>
            </div>
            <p className={styles.modalDescription}>Choose when the bot should sell these shares. The take-profit bot must be running {mode === "paper" ? "in Paper mode" : "in Live mode"} for this to happen; start it under Bots on this page.{mode === "paper" && " The target is the price before fees, as it is live."}{position && " If you bought these shares in several orders, each buy gets its own target, based on its own price."}</p>
            <form action={action} className={styles.trackForm}>
            <input type="hidden" name={position ? "assetId" : "orderId"} value={sourceId} />
            <label>Take-profit target
                <select
                    name="exitProfitMode"
                    value={exitProfitMode}
                    onChange={(event) => setExitProfitMode(event.target.value as "percentage" | "price_per_share")}
                >
                    <option value="percentage">Profit percentage</option>
                    <option value="price_per_share">Sell price per share</option>
                </select>
            </label>
            {exitProfitMode === "percentage" ? <label>Profit %
                <input name="targetProfitPercent" type="number" min="0.01" step="0.01" placeholder="10" required />
            </label> : <label>Price per share
                <input name="targetProfitPricePerShare" type="number" min="0.0001" max="1" step="0.0001" placeholder="0.75" required />
            </label>}
            <div className={styles.trackActions}>
                <button type="button" className={styles.secondaryButton} onClick={() => setIsOpen(false)}>Cancel</button>
                <button type="submit" className={styles.trackButton} disabled={pending}>
                    {pending ? "Saving…" : "Save take-profit target"}
                </button>
            </div>
            </form>
        {state.message && <p className={state.status === "error" || state.status === "setup-required" ? styles.errorText : styles.successText} role={state.status === "error" || state.status === "setup-required" ? "alert" : "status"}>
            {state.message}
        </p>}
        </section>
        </div>}
    </div>;
}
