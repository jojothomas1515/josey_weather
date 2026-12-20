'use client';

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { cancelPolymarketOrder, type PolymarketOrderActionState } from "@/actions/polymarket.actions";
import styles from "@/app/dashboard/trades/Trades.module.css";

const initialState: PolymarketOrderActionState = { status: "idle", message: "" };

export default function CancelOrderButton({ orderId, orderLabel }: { orderId: string; orderLabel: string }) {
    const router = useRouter();
    const [confirming, setConfirming] = useState(false);
    const [state, action, pending] = useActionState(
        async (previousState: PolymarketOrderActionState, formData: FormData) => {
            const result = await cancelPolymarketOrder(previousState, formData);
            setConfirming(false);
            // Refresh on failure too: the order may have filled or closed already.
            router.refresh();
            return result;
        },
        initialState,
    );
    const failed = state.status === "error" || state.status === "setup-required";

    return <div className={styles.trackControl}>
        {confirming ? <form action={action} className={styles.cancelConfirm}>
            <input type="hidden" name="orderId" value={orderId} />
            <span>Cancel the unfilled shares?</span>
            <button type="button" className={styles.secondaryButton} onClick={() => setConfirming(false)} disabled={pending}>Keep order</button>
            <button type="submit" className={styles.trackButton} disabled={pending}>{pending ? "Cancelling…" : "Yes, cancel"}</button>
        </form> : state.status !== "success" && <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setConfirming(true)}
            aria-label={`Cancel order for ${orderLabel}`}
        >Cancel order</button>}
        {state.message && !confirming && <p className={failed ? styles.errorText : styles.successText} role={failed ? "alert" : "status"}>{state.message}</p>}
    </div>;
}
