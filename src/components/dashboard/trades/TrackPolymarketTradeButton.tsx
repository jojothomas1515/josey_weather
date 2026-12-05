'use client';

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import {
    trackPolymarketTrade,
    type TrackPolymarketTradeActionState,
} from "@/actions/tracked-trades.actions";
import styles from "@/app/dashboard/trades/Trades.module.css";

const initialState: TrackPolymarketTradeActionState = { status: "idle", message: "" };

export default function TrackPolymarketTradeButton({ orderId, alreadyTracked }: {
    orderId: string;
    alreadyTracked: boolean;
}) {
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [exitProfitMode, setExitProfitMode] = useState<"percentage" | "price_per_share">("percentage");
    const [state, action, pending] = useActionState(
        async (previousState: TrackPolymarketTradeActionState, formData: FormData) => {
            const result = await trackPolymarketTrade(previousState, formData);
            if (result.status === "success") {
                setIsOpen(false);
                router.refresh();
            }
            return result;
        },
        initialState,
    );

    if (alreadyTracked) return <span className={styles.trackedLabel}>Target saved</span>;

    return <div className={styles.trackControl}>
        {!isOpen ? <button className={styles.trackButton} type="button" onClick={() => setIsOpen(true)}>
            Track for take profit
        </button> : <form action={action} className={styles.trackForm}>
            <input type="hidden" name="orderId" value={orderId} />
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
        </form>}
        {state.message && <p className={state.status === "error" || state.status === "setup-required" ? styles.errorText : styles.successText} role={state.status === "error" || state.status === "setup-required" ? "alert" : "status"}>
            {state.message}
        </p>}
    </div>;
}
