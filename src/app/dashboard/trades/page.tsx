import styles from "./Trades.module.css";
import { dummyTrades } from "@/lib/dummy-trades";

function formatDate(value: string) {
    return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function TradesPage() {
    const filledShares = dummyTrades.reduce((sum, trade) => sum + Number(trade.order.sizeMatched), 0);
    const remainingShares = dummyTrades.reduce((sum, trade) => sum + Number(trade.order.originalSize) - Number(trade.order.sizeMatched), 0);
    const openValue = dummyTrades.reduce((sum, trade) => sum + (Number(trade.order.originalSize) - Number(trade.order.sizeMatched)) * Number(trade.order.price), 0);

    return <main className={styles.page}>
        <header className={styles.heading}>
            <div>
                <p className={styles.eyebrow}>Portfolio</p>
                <h1>Trades</h1>
                <p>Track your open orders and recent fills.</p>
            </div>
            <span className={styles.demoBadge}><span />Demo data</span>
        </header>

        <div className={styles.notice}>Sample trades are shown using Polymarket open order and live user order event fields. No live trading data is connected.</div>

        <section className={styles.stats} aria-label="Trade summary">
            <div><span>Ongoing orders</span><strong>{dummyTrades.length}</strong></div>
            <div><span>Shares filled</span><strong>{filledShares}</strong></div>
            <div><span>Shares remaining</span><strong>{remainingShares}</strong></div>
            <div><span>Open order value</span><strong>${openValue.toFixed(2)}</strong></div>
        </section>

        <section className={styles.trades} aria-labelledby="ongoing-heading">
            <div className={styles.listHeading}><h2 id="ongoing-heading">Ongoing trades</h2><span>{dummyTrades.length} orders</span></div>
            <div className={styles.list}>
                {dummyTrades.map(({ order, liveOrder, eventTitle, marketQuestion }) => {
                    const originalSize = Number(order.originalSize);
                    const filled = Number(order.sizeMatched);
                    const remaining = originalSize - filled;
                    const fillPercent = originalSize > 0 ? (filled / originalSize) * 100 : 0;
                    const latest = liveOrder.payload;

                    return <article className={styles.trade} key={order.id}>
                        <div className={styles.tradeTop}>
                            <div className={styles.tradeTitle}>
                                <span className={`${styles.outcome} ${order.outcome.toLowerCase() === "yes" ? styles.yes : styles.no}`}>{order.outcome}</span>
                                <div><h3>{marketQuestion}</h3><p>{eventTitle}</p></div>
                            </div>
                            <span className={styles.status}><span />{order.status}</span>
                        </div>

                        <div className={styles.progressBlock}>
                            <div className={styles.progressMeta}><span>Fill progress</span><strong>{fillPercent.toFixed(0)}%</strong></div>
                            <div className={styles.progressTrack} role="progressbar" aria-valuenow={fillPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Order fill progress"><span style={{ width: `${fillPercent}%` }} /></div>
                        </div>

                        <div className={styles.orderDetails}>
                            <div><span>Side</span><strong>{order.side}</strong></div>
                            <div><span>Limit price</span><strong>{(Number(order.price) * 100).toFixed(1)}¢</strong></div>
                            <div><span>Order size</span><strong>{originalSize} shares</strong></div>
                            <div><span>Filled</span><strong>{filled} shares</strong></div>
                            <div><span>Remaining</span><strong>{remaining} shares</strong></div>
                            <div><span>Order type</span><strong>{order.orderType}</strong></div>
                        </div>

                        <footer className={styles.tradeFooter}>
                            <span>Placed {formatDate(order.createdAt)}</span>
                            <span>Live update: {latest.orderEventType.toLowerCase()} · {latest.status?.toLowerCase()}</span>
                        </footer>
                    </article>;
                })}
            </div>
        </section>
    </main>;
}
