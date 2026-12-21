'use client';

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { resetPaperAccount, type PaperActionState } from "@/actions/paper.actions";
import styles from "@/app/dashboard/trades/Trades.module.css";

const initialState: PaperActionState = { status: "idle", message: "" };

export default function ResetPaperAccount({ startingBalance }: { startingBalance: string }) {
    const router = useRouter();
    const [isOpen, setIsOpen] = useState(false);
    const [state, action, pending] = useActionState(
        async (previousState: PaperActionState, formData: FormData) => {
            const result = await resetPaperAccount(previousState, formData);
            if (result.status === "success") {
                setIsOpen(false);
                router.refresh();
            }
            return result;
        },
        initialState,
    );

    return <section className={styles.resetPaper} aria-label="Reset paper account">
        {isOpen ? <form action={action} className={styles.trackForm}>
            <p>This deletes all paper positions, targets and history. Your real account is not affected.</p>
            <label>Starting balance ($)
                <input name="startingBalance" type="number" min="10" max="100000" step="0.01" defaultValue={Number(startingBalance)} required />
            </label>
            <div className={styles.trackActions}>
                <button type="button" className={styles.secondaryButton} disabled={pending} onClick={() => setIsOpen(false)}>Keep account</button>
                <button type="submit" className={styles.trackButton} disabled={pending}>{pending ? "Resetting…" : "Delete and reset"}</button>
            </div>
        </form> : <button type="button" className={styles.secondaryButton} onClick={() => setIsOpen(true)}>Reset paper account</button>}
        {state.message && <p className={state.status === "error" ? styles.errorText : styles.successText} role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
    </section>;
}
