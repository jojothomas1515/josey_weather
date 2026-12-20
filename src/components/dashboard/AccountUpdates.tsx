'use client';

import { useEffect, useEffectEvent, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTradingMode } from "@/lib/trading-mode";

const RETRY_MS = 15_000;
const LIVE_BACKUP_MS = 60_000;

/** Reloads the page's data in place when the server reports a change. `version` is the one this page shows. */
export function AccountUpdates({ version }: { version: string | null }) {
    const router = useRouter();
    const mode = useTradingMode();
    const onTradesPage = usePathname() === "/dashboard/trades";
    const [refreshing, startRefresh] = useTransition();
    const refreshAgain = useRef(false);

    const refresh = useEffectEvent(() => {
        if (refreshing) refreshAgain.current = true;
        else startRefresh(() => router.refresh());
    });
    const receiveVersion = useEffectEvent((latest: string) => {
        if (latest !== version) refresh();
    });

    useEffect(() => {
        if (refreshing || !refreshAgain.current) return;
        refreshAgain.current = false;
        refresh();
    }, [refreshing]);

    useEffect(() => {
        if (!mode) return;
        let source: EventSource | undefined;
        let retry: ReturnType<typeof setTimeout> | undefined;
        let wasConnected = false;

        function connect() {
            clearTimeout(retry);
            const current = new EventSource(`/api/account-updates?mode=${mode}`);
            source = current;
            current.addEventListener("open", () => {
                // Polymarket events sent while disconnected were missed. Database changes are caught by the version.
                if (wasConnected && mode === "live") refresh();
                wasConnected = true;
            });
            current.addEventListener("version", (event) => receiveVersion(event.data));
            current.addEventListener("changed", () => refresh());
            current.addEventListener("error", () => {
                // The browser retries dropped connections itself, but gives up after an error response.
                if (current.readyState === EventSource.CLOSED && source === current) retry = setTimeout(connect, RETRY_MS);
            });
        }
        function disconnect() {
            clearTimeout(retry);
            source?.close();
            source = undefined;
        }
        // Browsers allow only a few of these connections per site, so hidden tabs give theirs up.
        function followVisibility() {
            if (document.hidden) disconnect();
            else if (!source) connect();
        }

        followVisibility();
        document.addEventListener("visibilitychange", followVisibility);
        return () => {
            document.removeEventListener("visibilitychange", followVisibility);
            disconnect();
        };
    }, [mode]);

    // Polymarket does not report deposits, withdrawals, redemptions or market results.
    useEffect(() => {
        if (mode !== "live" || !onTradesPage) return;
        const timer = setInterval(() => {
            if (!document.hidden) refresh();
        }, LIVE_BACKUP_MS);
        return () => clearInterval(timer);
    }, [mode, onTradesPage]);

    return null;
}
