import MarketTitle from "@/components/dashboard/trades/MarketTitle";
import styles from "@/app/dashboard/trades/Trades.module.css";

type TrackedTradeDisplay = {
    id: string;
    orderId: string;
    conditionId: string;
    assetId: string;
    entryPricePerShare: string;
    entryShares: string;
    exitProfitMode: "price_per_share" | "percentage";
    targetProfitPercent: string | null;
    targetProfitPricePerShare: string | null;
    status: "tracking" | "closing" | "closed";
    exitOrderId: string | null;
    createdAt: string;
    closedAt: string | null;
    marketTitle: string;
    eventTitle: string;
    eventSlug: string | null;
};

function price(value: number | string) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? `${(parsed * 100).toFixed(2)}¢` : "—";
}

function number(value: string) {
    return Number(value).toLocaleString("en", { maximumFractionDigits: 4 });
}

function date(value: string) {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime())
        ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(parsed)
        : "Unknown date";
}

export default function TrackedTradesSection({ trades, mode = "live" }: {
    trades: TrackedTradeDisplay[];
    mode?: "live" | "paper";
}) {
    return <section className={`${styles.trades} ${styles.trackedSection}`} aria-labelledby="tracked-heading">
        <div className={styles.listHeading}>
            <div>
                <h2 id="tracked-heading">{mode === "paper" ? "Tracked paper trades" : "Tracked trades"}</h2>
                <p>{mode === "paper"
                    ? "Take-profit targets for the bot to sell on paper."
                    : "Polymarket order details and take-profit settings saved to your account."}</p>
            </div>
        </div>
        {trades.length ? <div className={styles.list}>
            {trades.map((trade) => {
                const target = trade.exitProfitMode === "percentage"
                    ? Number(trade.entryPricePerShare) * (1 + Number(trade.targetProfitPercent) / 100)
                    : Number(trade.targetProfitPricePerShare);
                return <article className={styles.trade} key={trade.id}>
                    <div className={styles.tradeTop}>
                        <div className={styles.tradeTitle}>
                            <span className={`${styles.outcome} ${styles.yes}`}>Tracked</span>
                            <div><MarketTitle title={trade.marketTitle} eventSlug={trade.eventSlug} /><p>{trade.eventTitle} · {trade.conditionId.slice(0, 14)}…</p></div>
                        </div>
                        <span className={styles.status}><span />{trade.status}</span>
                    </div>
                    <div className={styles.orderDetails}>
                        <div><span>Entry price</span><strong>{price(trade.entryPricePerShare)}</strong></div>
                        <div><span>Filled shares</span><strong>{number(trade.entryShares)}</strong></div>
                        <div><span>Target rule</span><strong>{trade.exitProfitMode === "percentage" ? `${trade.targetProfitPercent}% profit` : `${price(trade.targetProfitPricePerShare ?? "—")} per share`}</strong></div>
                        <div><span>Take-profit target</span><strong>{price(target)}</strong></div>
                        <div><span>Entry order</span><strong title={trade.orderId}>{trade.orderId.slice(0, 12)}…</strong></div>
                    </div>
                    <footer className={styles.tradeFooter}>
                        <span>Tracking since {date(trade.createdAt)}</span>
                        {trade.closedAt && <span>Closed {date(trade.closedAt)}</span>}
                    </footer>
                </article>;
            })}
        </div> : <p className={styles.empty}>{mode === "paper"
            ? "Choose a paper buy from your history below to save its take-profit target."
            : "Choose a filled buy order above to save its take-profit target."}</p>}
    </section>;
}
