'use client';

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
    setTrackedTradesBotDesiredState,
    type TrackedTradesBotActionState,
} from "@/actions/bot.actions";
import styles from "./TrackedTradesBotControls.module.css";

const initialActionState: TrackedTradesBotActionState = { status: "idle", message: "" };

export default function TrackedTradesBotControls({ status, canStart }: {
    status: { desiredState: "running" | "stopped"; workerActive: boolean; lastError: string | null };
    canStart: boolean;
}) {
    const router = useRouter();
    const [actionState, action, pending] = useActionState(
        async (previousState: TrackedTradesBotActionState, formData: FormData) => {
            const result = await setTrackedTradesBotDesiredState(previousState, formData);
            if (result.status === "success") router.refresh();
            return result;
        },
        initialActionState,
    );
    const requested = status.desiredState === "running";

    return <div className={styles.panel}>
        <div className={styles.statusLine}>
            <span className={`${styles.indicator} ${status.workerActive ? styles.active : ""}`} />
            <strong>{requested
                ? status.lastError ? "Bot startup needs attention" : status.workerActive ? "Bot is running" : "Start requested"
                : status.workerActive ? "Stop requested · shutting down" : "Bot is stopped"}</strong>
        </div>
        {requested && !status.workerActive && <p className={styles.hint}>Waiting for the bot worker to claim this request.</p>}
        {!requested && status.workerActive && <p className={styles.hint}>The worker will release its lease after it stops the bot.</p>}
        {!canStart && !requested && <p className={styles.hint}>Connect Polymarket and add a wallet signing key before starting automated trading.</p>}
        {status.lastError && <p className={styles.error} role="status">The worker reported a startup problem. Check Polymarket connection settings, then start again.</p>}
        <form action={action}>
            <input type="hidden" name="desiredState" value={requested ? "stopped" : "running"} />
            <button type="submit" disabled={pending || (!requested && !canStart)}>
                {pending ? "Saving…" : requested ? "Stop tracked-trades bot" : "Start tracked-trades bot"}
            </button>
        </form>
        {actionState.message && <p className={actionState.status === "error" || actionState.status === "setup-required" ? styles.error : styles.hint} role={actionState.status === "error" || actionState.status === "setup-required" ? "alert" : "status"}>
            {actionState.message}
        </p>}
    </div>;
}
