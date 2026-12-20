import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/get-current-session";
import BotsSection from "@/components/dashboard/trades/BotsSection";
import LiveTradesView from "@/components/dashboard/trades/LiveTradesView";
import PaperTradesView from "@/components/dashboard/trades/PaperTradesView";
import TradingModeSwitch from "@/components/dashboard/trades/TradingModeSwitch";
import styles from "./Trades.module.css";

export default async function TradesPage({ searchParams }: {
    searchParams: Promise<{ view?: string | string[] }>;
}) {
    const [session, { view }] = await Promise.all([getCurrentSession(), searchParams]);
    if (!session) redirect("/login");

    const userId = session.user.id;
    // The mode is saved in the browser. Without one in the address, TradingModeSwitch adds it and nothing else loads yet.
    const mode = view === "paper" || view === "live" ? view : null;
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
            <TradingModeSwitch view={mode} />
        </header>
        {mode === "paper" && <PaperTradesView userId={userId} bots={bots} />}
        {mode === "live" && <LiveTradesView userId={userId} bots={bots} />}
    </main>;
}
