import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/get-current-session";
import BotsSection from "@/components/dashboard/trades/BotsSection";
import LiveTradesView from "@/components/dashboard/trades/LiveTradesView";
import PaperTradesView from "@/components/dashboard/trades/PaperTradesView";
import styles from "./Trades.module.css";

export default async function TradesPage({ searchParams }: {
    searchParams: Promise<{ view?: string | string[] }>;
}) {
    const [session, { view }] = await Promise.all([getCurrentSession(), searchParams]);
    if (!session) redirect("/login");

    const userId = session.user.id;
    const isPaper = view === "paper";
    const bots = <BotsSection userId={userId} />;

    return <main className={styles.page}>
        <header className={styles.heading}>
            <div>
                <p className={styles.eyebrow}>Portfolio</p>
                <h1>Trades</h1>
                <p>{isPaper
                    ? "Practice trades with virtual money, live prices and Polymarket fees."
                    : "Open orders and saved take-profit targets for your Polymarket account."}</p>
            </div>
            <nav className={styles.viewTabs} aria-label="Account">
                <Link href="/dashboard/trades" aria-current={isPaper ? undefined : "page"}>Live</Link>
                <Link href="/dashboard/trades?view=paper" aria-current={isPaper ? "page" : undefined}>Paper</Link>
            </nav>
        </header>
        {isPaper ? <PaperTradesView userId={userId} bots={bots} /> : <LiveTradesView userId={userId} bots={bots} />}
    </main>;
}
