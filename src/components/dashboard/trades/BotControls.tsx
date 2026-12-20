'use client';

import { useActionState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    setBotDesiredState,
    type BotActionState,
} from "@/actions/bot.actions";
import type { UserBot } from "@/bot/control";
import styles from "./BotControls.module.css";

const initialActionState: BotActionState = { status: "idle", message: "" };

export default function BotControls({ bot, canStart }: { bot: UserBot; canStart: boolean }) {
    const { botType, name, description, status } = bot;
    const router = useRouter();
    const [refreshing, startRefresh] = useTransition();
    const [actionState, action, pending] = useActionState(
        async (previousState: BotActionState, formData: FormData) => {
            const result = await setBotDesiredState(previousState, formData);
            if (result.status === "success") router.refresh();
            return result;
        },
        initialActionState,
    );
    const requested = status.desiredState === "running";
    const waitingForWorker = requested !== status.workerActive;

    return <article className={styles.panel}>
        <div>
            <h3>{name}</h3>
            <p className={styles.hint}>{description}</p>
        </div>
        <div className={styles.statusLine}>
            <span className={`${styles.indicator} ${status.workerActive ? styles.active : ""}`} />
            <strong>{requested
                ? status.lastError ? "Bot startup needs attention" : status.workerActive ? "Bot is running" : "Start requested"
                : status.workerActive ? "Stop requested · shutting down" : "Bot is stopped"}</strong>
        </div>
        {requested && !status.workerActive && <p className={styles.hint}>Waiting for the bot worker to claim this request.</p>}
        {!requested && status.workerActive && <p className={styles.hint}>The worker will release its lease after it stops the bot.</p>}
        {!canStart && !requested && <p className={styles.hint}><Link href="/dashboard/settings">Connect Polymarket and add a wallet signing key</Link> before starting this bot.</p>}
        {status.lastError && <p className={styles.error} role="status">The worker reported a startup problem. Check Polymarket connection settings, then start again.</p>}
        <div className={styles.actions}>
            <form action={action}>
                <input type="hidden" name="botType" value={botType} />
                <input type="hidden" name="desiredState" value={requested ? "stopped" : "running"} />
                <button type="submit" disabled={pending || (!requested && !canStart)} aria-label={`${requested ? "Stop bot" : "Start bot"}: ${name}`}>
                    {pending ? "Saving…" : requested ? "Stop bot" : "Start bot"}
                </button>
            </form>
            {waitingForWorker && <button type="button" className={styles.refresh} disabled={refreshing} onClick={() => startRefresh(() => router.refresh())} aria-label={`Refresh status: ${name}`}>
                {refreshing ? "Refreshing…" : "Refresh status"}
            </button>}
        </div>
        {actionState.message && <p className={actionState.status === "error" || actionState.status === "setup-required" ? styles.error : styles.hint} role={actionState.status === "error" || actionState.status === "setup-required" ? "alert" : "status"}>
            {actionState.message}
        </p>}
    </article>;
}
