'use client';

import { useActionState } from "react";
import { exitPaperPosition, type PaperActionState } from "@/actions/paper.actions";
import styles from "@/app/dashboard/trades/Trades.module.css";

const initialState: PaperActionState = { status: "idle", message: "" };

/** Sells a whole paper position at the market price in one click. */
export default function ExitPaperPosition({ assetId, label, onSold }: {
    assetId: string;
    label: string;
    onSold: (message: string) => void;
}) {
    const [state, action, pending] = useActionState(
        async (previousState: PaperActionState, formData: FormData) => {
            const result = await exitPaperPosition(previousState, formData);
            if (result.status === "success") onSold(result.message);
            return result;
        },
        initialState,
    );

    return <form action={action} className={styles.trackControl}>
        <input type="hidden" name="assetId" value={assetId} />
        <button type="submit" className={styles.trackButton} disabled={pending} aria-label={`Exit ${label}`}>
            {pending ? "Exiting…" : "Exit"}
        </button>
        {state.status === "error" && <p className={styles.errorText} role="alert">{state.message}</p>}
    </form>;
}
