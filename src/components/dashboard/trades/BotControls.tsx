'use client';

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setBotDesiredState, type BotActionState } from "@/actions/bot.actions";
import type { UserBot } from "@/bot/control";
import type { BotMode } from "@/bot/executors/types";
import styles from "./BotControls.module.css";

const initialActionState: BotActionState = { status: "idle", message: "" };

function ActionMessage({ state }: { state: BotActionState }) {
    if (!state.message) return null;
    const failed = state.status === "error" || state.status === "setup-required";
    return <p className={failed ? styles.error : styles.hint} role={failed ? "alert" : "status"}>{state.message}</p>;
}

/** A bot has no mode switch of its own: it starts in the page's mode and keeps that mode until it stops. */
export default function BotControls({ bot, mode, canStartLive }: { bot: UserBot; mode: BotMode; canStartLive: boolean }) {
    const { botType, name, description, status } = bot;
    const router = useRouter();
    const [refreshing, startRefresh] = useTransition();
    const [confirmingLive, setConfirmingLive] = useState(false);
    const [actionState, action, pending] = useActionState(
        async (_previousState: BotActionState, formData: FormData) => {
            const result = await setBotDesiredState(initialActionState, formData);
            setConfirmingLive(false);
            // Refresh after a refusal too: it usually means this page is out of date.
            router.refresh();
            return result;
        },
        initialActionState,
    );
    const requested = status.desiredState === "running";
    const waitingForWorker = requested !== status.workerActive;
    const active = requested || status.workerActive;
    const isLive = status.mode === "live";
    const inOtherMode = active && status.mode !== mode;
    const needsLiveSetup = mode === "live" && !canStartLive;
    const canStart = !needsLiveSetup && !inOtherMode;

    return <article className={styles.panel}>
        <div>
            <h3>{name}</h3>
            <p className={styles.hint}>{description}</p>
        </div>
        <div className={styles.statusLine}>
            <span className={`${styles.indicator} ${status.workerActive ? styles.active : ""}`} />
            <strong>{requested
                ? status.lastError ? "Bot startup needs attention"
                    : status.workerActive ? isLive ? "Running live" : "Running in paper" : "Start requested"
                : status.workerActive ? "Stop requested · shutting down" : "Bot is stopped"}</strong>
        </div>
        {requested && !status.workerActive && <p className={styles.hint}>Waiting for the bot worker to claim this request.</p>}
        {!requested && status.workerActive && <p className={styles.hint}>The worker will release its lease after it stops the bot.</p>}
        {needsLiveSetup && !requested && <p className={styles.hint}><Link href="/dashboard/settings">Connect Polymarket and add a wallet signing key</Link> before starting this bot live.</p>}
        {inOtherMode && <p className={styles.hint}>This bot is still in {isLive ? "Live" : "Paper"} mode. To use it in {mode === "live" ? "Live" : "Paper"}, stop it, wait for it to shut down, then start it here.</p>}
        {status.lastError && <p className={styles.error} role="status">The worker reported a startup problem. {isLive ? "Check Polymarket connection settings, then start again." : "Stop the bot, then start it again."}</p>}
        <div className={styles.actions}>
            {!requested && mode === "live" ? <button type="button" disabled={pending || !canStart || confirmingLive} onClick={() => setConfirmingLive(true)} aria-label={`Start bot: ${name}`}>
                {pending ? "Saving…" : "Start live"}
            </button> : <form action={action}>
                <input type="hidden" name="botType" value={botType} />
                <input type="hidden" name="mode" value={mode} />
                <input type="hidden" name="desiredState" value={requested ? "stopped" : "running"} />
                <button type="submit" disabled={pending || (!requested && !canStart)} aria-label={`${requested ? "Stop bot" : "Start bot"}: ${name}`}>
                    {pending ? "Saving…" : requested ? "Stop bot" : "Start in paper"}
                </button>
            </form>}
            {waitingForWorker && <button type="button" className={styles.refresh} disabled={refreshing} onClick={() => startRefresh(() => router.refresh())} aria-label={`Refresh status: ${name}`}>
                {refreshing ? "Refreshing…" : "Refresh status"}
            </button>}
        </div>
        {confirmingLive && !requested && mode === "live" && canStart && <form action={action} className={styles.confirm} role="group" aria-label={`Confirm live start: ${name}`}>
            <input type="hidden" name="botType" value={botType} />
            <input type="hidden" name="mode" value="live" />
            <input type="hidden" name="desiredState" value="running" />
            <p>In Live mode this bot sells your real Polymarket positions. Start it?</p>
            <div className={styles.actions}>
                <button type="submit" disabled={pending}>Yes, start live</button>
                <button type="button" className={styles.refresh} disabled={pending} onClick={() => setConfirmingLive(false)}>Cancel</button>
            </div>
        </form>}
        <ActionMessage state={actionState} />
    </article>;
}
