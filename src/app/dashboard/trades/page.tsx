import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/get-current-session";
import { tradesUrl } from "@/lib/trades-url";
import BotsSection from "@/components/dashboard/trades/BotsSection";
import LiveTradesView from "@/components/dashboard/trades/LiveTradesView";
import PaperTradesView from "@/components/dashboard/trades/PaperTradesView";
import TradingModeSwitch from "@/components/dashboard/trades/TradingModeSwitch";
import styles from "./Trades.module.css";

export default async function TradesPage({ searchParams }: {
    searchParams: Promise<{ view?: string | string[]; tab?: string | string[] }>;
}) {
    const [session, { view, tab: requestedTab }] = await Promise.all([getCurrentSession(), searchParams]);
    if (!session) redirect("/login");

    const userId = session.user.id;
    // The mode is saved in the browser. Without one in the address, TradingModeSwitch adds it and nothing else loads yet.
    const mode = view === "paper" || view === "live" ? view : null;
    const tab = requestedTab === "history" ? "history" : "open";
    const bots = mode && <BotsSection userId={userId} mode={mode} />;

    return <main className={styles.page}>
        <header className={styles.heading}>
            <div>
                <p className={styles.eyebrow}>Portfolio</p>
                <h1>Trades</h1>
                <p>{mode === "paper" ? "Practice trades with virtual money, live prices and Polymarket fees."
                    : mode === "live" ? "Open orders and saved take-profit targets for your Polymarket account."
                        : "Loading your trades…"}</p>
            </div>
            <TradingModeSwitch view={mode} tab={tab} />
        </header>
        {mode && <nav className={`${styles.viewTabs} ${styles.sectionTabs}`} aria-label="Trades sections">
            <Link href={tradesUrl(mode)} aria-current={tab === "open" ? "page" : undefined}>Open trades</Link>
            <Link href={tradesUrl(mode, "history")} aria-current={tab === "history" ? "page" : undefined}>History</Link>
        </nav>}
        {mode === "paper" && <PaperTradesView userId={userId} tab={tab} bots={bots} />}
        {mode === "live" && <LiveTradesView userId={userId} tab={tab} bots={bots} />}
    </main>;
}
