'use client';

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    setBotDesiredState,
    setBotMode,
    type BotActionState,
} from "@/actions/bot.actions";
import type { UserBot } from "@/bot/control";
import styles from "./BotControls.module.css";

const initialActionState: BotActionState = { status: "idle", message: "" };

function ActionMessage({ state }: { state: BotActionState }) {
    if (!state.message) return null;
    const failed = state.status === "error" || state.status === "setup-required";
    return <p className={failed ? styles.error : styles.hint} role={failed ? "alert" : "status"}>{state.message}</p>;
}

export default function BotControls({ bot, canStartLive }: { bot: UserBot; canStartLive: boolean }) {
    const { botType, name, description, status } = bot;
    const router = useRouter();
    const [refreshing, startRefresh] = useTransition();
    const [confirmingLive, setConfirmingLive] = useState(false);
    const [actionState, action, pending] = useActionState(
        async (_previousState: BotActionState, formData: FormData) => {
            const changingMode = formData.get("intent") === "mode";
            const result = await (changingMode ? setBotMode : setBotDesiredState)(initialActionState, formData);
            setConfirmingLive(false);
            // Refresh after a refusal too: it usually means this page is out of date.
            router.refresh();
            return result;
        },
        initialActionState,
    );
    const requested = status.desiredState === "running";
    const waitingForWorker = requested !== status.workerActive;
    const isLive = status.mode === "live";
    const canChangeMode = !requested && !status.workerActive && !pending;
    const canStart = !isLive || canStartLive;

    return <article className={styles.panel}>
        <div>
            <h3>{name}</h3>
            <p className={styles.hint}>{description}</p>
        </div>
        <form action={action} className={styles.modes} role="group" aria-label={`Trading mode: ${name}`}>
            <input type="hidden" name="intent" value="mode" />
            <input type="hidden" name="botType" value={botType} />
            <button type="submit" name="mode" value="paper" aria-pressed={!isLive} disabled={!canChangeMode || !isLive}>Paper</button>
            <button type="button" aria-pressed={isLive} disabled={!canChangeMode || isLive} onClick={() => setConfirmingLive(true)}>Live</button>
        </form>
        {confirmingLive && canChangeMode && !isLive && <form action={action} className={styles.confirm} role="group" aria-label={`Confirm live mode: ${name}`}>
            <input type="hidden" name="intent" value="mode" />
            <input type="hidden" name="botType" value={botType} />
            <input type="hidden" name="mode" value="live" />
            <p>In Live mode this bot sells your real Polymarket positions. Switch to Live?</p>
            <div className={styles.actions}>
                <button type="submit">Switch to Live</button>
                <button type="button" className={styles.refresh} onClick={() => setConfirmingLive(false)}>Keep Paper</button>
            </div>
        </form>}
        {(requested || status.workerActive) && <p className={styles.hint}>Stop the bot to change its mode.</p>}
        <div className={styles.statusLine}>
            <span className={`${styles.indicator} ${status.workerActive ? styles.active : ""}`} />
            <strong>{requested
                ? status.lastError ? "Bot startup needs attention"
                    : status.workerActive ? isLive ? "Running live" : "Running in paper" : "Start requested"
                : status.workerActive ? "Stop requested · shutting down" : "Bot is stopped"}</strong>
        </div>
        {requested && !status.workerActive && <p className={styles.hint}>Waiting for the bot worker to claim this request.</p>}
        {!requested && status.workerActive && <p className={styles.hint}>The worker will release its lease after it stops the bot.</p>}
        {!canStart && !requested && <p className={styles.hint}><Link href="/dashboard/settings">Connect Polymarket and add a wallet signing key</Link> before starting this bot live.</p>}
        {status.lastError && <p className={styles.error} role="status">The worker reported a startup problem. {isLive ? "Check Polymarket connection settings, then start again." : "Stop the bot, then start it again."}</p>}
        <div className={styles.actions}>
            <form action={action}>
                <input type="hidden" name="botType" value={botType} />
                <input type="hidden" name="mode" value={status.mode} />
                <input type="hidden" name="desiredState" value={requested ? "stopped" : "running"} />
                <button type="submit" disabled={pending || (!requested && !canStart)} aria-label={`${requested ? "Stop bot" : "Start bot"}: ${name}`}>
                    {pending ? "Saving…" : requested ? "Stop bot" : isLive ? "Start live" : "Start in paper"}
                </button>
            </form>
            {waitingForWorker && <button type="button" className={styles.refresh} disabled={refreshing} onClick={() => startRefresh(() => router.refresh())} aria-label={`Refresh status: ${name}`}>
                {refreshing ? "Refreshing…" : "Refresh status"}
            </button>}
        </div>
        <ActionMessage state={actionState} />
    </article>;
}
