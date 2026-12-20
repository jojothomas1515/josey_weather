'use client';

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BotMode } from "@/bot/executors/types";
import { setTradingMode, useTradingMode } from "@/lib/trading-mode";
import styles from "@/app/dashboard/trades/Trades.module.css";

/** Switches the saved mode, and keeps the view the server rendered in step with it. */
export default function TradingModeSwitch({ view }: { view: BotMode | null }) {
    const router = useRouter();
    const savedMode = useTradingMode();
    const [loading, startLoading] = useTransition();
    const selected = savedMode ?? view;

    useEffect(() => {
        if (!savedMode || savedMode === view) return;
        startLoading(() => router.replace(`/dashboard/trades?view=${savedMode}${window.location.hash}`, { scroll: false }));
    }, [savedMode, view, router]);

    return <div className={styles.viewTabs} role="group" aria-label="Trading mode" aria-busy={loading}>
        <button type="button" aria-pressed={selected === "live"} onClick={() => setTradingMode("live")}>Live</button>
        <button type="button" aria-pressed={selected === "paper"} onClick={() => setTradingMode("paper")}>Paper</button>
    </div>;
}
