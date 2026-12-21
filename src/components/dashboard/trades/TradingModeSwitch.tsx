'use client';

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BotMode } from "@/bot/executors/types";
import { tradesUrl, type TradesTab } from "@/lib/trades-url";
import { setTradingMode, useTradingMode } from "@/lib/trading-mode";
import styles from "@/app/dashboard/trades/Trades.module.css";

/** Switches the saved mode, and keeps the view the server rendered in step with it. */
export default function TradingModeSwitch({ view, tab }: { view: BotMode | null; tab: TradesTab }) {
    const router = useRouter();
    const savedMode = useTradingMode();
    const [loading, startLoading] = useTransition();
    const selected = savedMode ?? view;

    useEffect(() => {
        if (!savedMode || savedMode === view) return;
        startLoading(() => router.replace(tradesUrl(savedMode, tab) + window.location.hash, { scroll: false }));
    }, [savedMode, view, tab, router]);

    return <div className={styles.viewTabs} role="group" aria-label="Trading mode" aria-busy={loading}>
        <button type="button" aria-pressed={selected === "live"} onClick={() => setTradingMode("live")}>Live</button>
        <button type="button" aria-pressed={selected === "paper"} onClick={() => setTradingMode("paper")}>Paper</button>
    </div>;
}
