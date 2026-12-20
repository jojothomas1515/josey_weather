import "server-only";

import type { BotMode } from "@/bot/executors/types";
import { getAccountVersion } from "@/lib/account-version";
import db from "@/lib/drizzle";
import { subscribeToAccountForUser } from "@/lib/polymarket-account";

/** version: our database changed. changed: Polymarket reported something about the user's account. */
export type AccountUpdate = { type: "version"; version: string } | { type: "changed" };

export type AccountStream = AsyncIterable<unknown> & { close: () => Promise<void> };

type Listener = (update: AccountUpdate) => void;

type Watch = {
    listeners: Map<Listener, BotMode>;
    version: string | null;
    versionTimer?: ReturnType<typeof setTimeout>;
    /** Aborting it ends the Polymarket connection and its reconnect loop. */
    stream?: AbortController;
    changedTimer?: ReturnType<typeof setTimeout>;
    followUpTimer?: ReturnType<typeof setTimeout>;
    closeTimer?: ReturnType<typeof setTimeout>;
};

const defaultTimings = {
    versionMs: 2_000,
    /** Groups a burst of account events into one update. */
    groupMs: 500,
    /** Polymarket's positions can lag behind its trade events, so one more update follows. */
    followUpMs: 5_000,
    reconnectMs: 2_000,
    maxReconnectMs: 60_000,
    /** Keeps connections briefly after the last tab leaves, so a reload does not reopen them. */
    closeMs: 10_000,
};

/** Shares one database check and one Polymarket account stream between all of a user's open tabs. */
export function createAccountUpdates({ readVersion, openStream, timings = defaultTimings }: {
    readVersion: (userId: string) => Promise<string>;
    /** Returns null when the user has no usable Polymarket credentials. */
    openStream: (userId: string) => Promise<AccountStream | null>;
    timings?: typeof defaultTimings;
}) {
    const watches = new Map<string, Watch>();

    const hasLiveListener = (watch: Watch) => [...watch.listeners.values()].includes("live");

    function sendChanged(watch: Watch) {
        for (const [listener, mode] of watch.listeners) if (mode === "live") listener({ type: "changed" });
    }

    function reportChanged(watch: Watch) {
        watch.changedTimer ??= setTimeout(() => {
            watch.changedTimer = undefined;
            sendChanged(watch);
        }, timings.groupMs);
        clearTimeout(watch.followUpTimer);
        watch.followUpTimer = setTimeout(() => sendChanged(watch), timings.followUpMs);
    }

    async function checkVersion(userId: string, watch: Watch) {
        const version = await readVersion(userId).catch(() => null);
        if (watches.get(userId) !== watch) return;
        if (version !== null && version !== watch.version) {
            watch.version = version;
            for (const listener of watch.listeners.keys()) listener({ type: "version", version });
        }
        watch.versionTimer = setTimeout(() => void checkVersion(userId, watch), timings.versionMs);
    }

    async function runStream(userId: string, watch: Watch, signal: AbortSignal) {
        let delay = timings.reconnectMs;
        let connectedBefore = false;
        while (!signal.aborted) {
            let stream: AccountStream | null = null;
            const close = () => void stream?.close().catch(() => undefined);
            signal.addEventListener("abort", close);
            try {
                stream = await openStream(userId);
                if (signal.aborted) return close();
                if (stream) {
                    // Something may have happened while disconnected.
                    if (connectedBefore) reportChanged(watch);
                    connectedBefore = true;
                    for await (const event of stream) {
                        void event;
                        if (signal.aborted) break;
                        delay = timings.reconnectMs;
                        reportChanged(watch);
                    }
                } else {
                    // Not set up yet. Saving credentials restarts this at once.
                    delay = timings.maxReconnectMs;
                }
            } catch {
                // Try again below. The page still refreshes once a minute meanwhile.
            } finally {
                signal.removeEventListener("abort", close);
                close();
            }
            if (signal.aborted) return;
            await new Promise<void>((resolve) => {
                const done = () => {
                    clearTimeout(timer);
                    signal.removeEventListener("abort", done);
                    resolve();
                };
                const timer = setTimeout(done, delay);
                signal.addEventListener("abort", done);
            });
            delay = Math.min(delay * 2, timings.maxReconnectMs);
        }
    }

    function startStream(userId: string, watch: Watch) {
        if (watch.stream) return;
        watch.stream = new AbortController();
        void runStream(userId, watch, watch.stream.signal);
    }

    function stopStream(watch: Watch) {
        watch.stream?.abort();
        watch.stream = undefined;
        clearTimeout(watch.changedTimer);
        clearTimeout(watch.followUpTimer);
        watch.changedTimer = undefined;
    }

    function closeUnused(userId: string, watch: Watch) {
        if (!hasLiveListener(watch)) stopStream(watch);
        if (watch.listeners.size) return;
        clearTimeout(watch.versionTimer);
        watches.delete(userId);
    }

    return {
        /** Sends the current version, then every update until the returned function is called. */
        watch(userId: string, mode: BotMode, listener: Listener): () => void {
            let watch = watches.get(userId);
            if (!watch) {
                watch = { listeners: new Map(), version: null };
                watches.set(userId, watch);
                void checkVersion(userId, watch);
            }
            const current = watch;
            clearTimeout(current.closeTimer);
            current.listeners.set(listener, mode);
            if (current.version !== null) listener({ type: "version", version: current.version });
            if (mode === "live") startStream(userId, current);

            return () => {
                if (!current.listeners.delete(listener)) return;
                clearTimeout(current.closeTimer);
                current.closeTimer = setTimeout(() => closeUnused(userId, current), timings.closeMs);
            };
        },
        /** Reconnects to Polymarket with the credentials that are saved now. */
        restartStream(userId: string) {
            const watch = watches.get(userId);
            if (!watch) return;
            stopStream(watch);
            if (hasLiveListener(watch)) startStream(userId, watch);
        },
    };
}

type AccountUpdates = ReturnType<typeof createAccountUpdates>;

// Routes and actions are bundled separately, so a module variable would not be shared between them.
const globalStore = globalThis as typeof globalThis & { accountUpdates?: AccountUpdates };

export const accountUpdates = globalStore.accountUpdates ??= createAccountUpdates({
    readVersion: (userId) => getAccountVersion(db, userId),
    openStream: subscribeToAccountForUser,
});
