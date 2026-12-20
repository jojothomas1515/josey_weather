import type { ReactNode } from "react";
import Link from "next/link";
import type { Market } from "@polymarket/client";
import db from "@/lib/drizzle";
import { getPaperOverview } from "@/lib/paper-account";
import publicClient from "@/services/polymarket";
import ResetPaperAccount from "@/components/dashboard/trades/ResetPaperAccount";
import TrackPolymarketTradeButton from "@/components/dashboard/trades/TrackPolymarketTradeButton";
import TrackedTradesSection from "@/components/dashboard/trades/TrackedTradesSection";
import styles from "@/app/dashboard/trades/Trades.module.css";

const sideLabels = { buy: "Buy", sell: "Bot sell", settlement: "Settled" } as const;

function usd(value: number, maximumFractionDigits = 2) {
    const amount = Math.abs(value).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits });
    return `${value < 0 && Number(amount.replaceAll(",", "")) !== 0 ? "−" : ""}$${amount}`;
}

const cents = (value: number) => `${(value * 100).toFixed(2)}¢`;
const shares = (value: string) => Number(value).toLocaleString("en", { maximumFractionDigits: 2 });
const date = (value: Date) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(value);

function outcomeClass(outcome: string) {
    const name = outcome.toLowerCase();
    return `${styles.outcome} ${name === "yes" ? styles.yes : name === "no" ? styles.no : ""}`;
}

function currentPrice(market: Market | undefined, assetId: string): number | null {
    const outcome = market && [market.outcomes.yes, market.outcomes.no].find((item) => item.tokenId === assetId);
    const price = outcome?.price == null ? Number.NaN : Number(outcome.price);
    return Number.isFinite(price) ? price : null;
}

/** Reads paper data and public market prices only. It never contacts the user's Polymarket account. */
export default async function PaperTradesView({ userId, bots }: { userId: string; bots: ReactNode }) {
    const overview = await getPaperOverview(db, userId);
    const { positions, orders, trackedTrades } = overview;
    const conditionIds = [...positions, ...orders, ...trackedTrades].map((row) => row.conditionId);
    const markets = await publicClient.getMarketsByConditionIds(conditionIds).catch(() => []);
    const marketsById = new Map<string | null, Market>(markets.map((market) => [market.conditionId ?? null, market]));
    const label = (conditionId: string) => {
        const market = marketsById.get(conditionId);
        return {
            title: market?.groupItemTitle || market?.question || `Market ${conditionId.slice(0, 10)}…`,
            eventTitle: market?.events[0]?.title ?? `Condition ${conditionId.slice(0, 12)}…`,
        };
    };

    const valued = positions.map((position) => {
        const price = currentPrice(marketsById.get(position.conditionId), position.assetId);
        return { ...position, price, value: price === null ? null : price * Number(position.shares) };
    });
    const positionValue = valued.some((position) => position.value === null)
        ? null
        : valued.reduce((sum, position) => sum + (position.value ?? 0), 0);
    const profit = positionValue === null
        ? null
        : Number(overview.cash) + positionValue - Number(overview.startingBalance);
    const trackedOrders = new Set(trackedTrades.map((trade) => trade.entryOrderId));
    const heldAssets = new Set(positions.map((position) => position.assetId));

    return <>
        <section className={styles.stats} aria-label="Paper account summary">
            <div><span>Paper cash</span><strong>{usd(Number(overview.cash))}</strong></div>
            <div><span>Position value</span><strong>{positionValue === null ? "—" : usd(positionValue)}</strong></div>
            <div><span>Fees paid</span><strong>{usd(Number(overview.feesPaid), 5)}</strong></div>
            <div><span>Profit after fees</span><strong>{profit === null ? "—" : usd(profit)}</strong></div>
        </section>
        {positionValue === null && <div className={styles.notice} role="status">
            Some market prices are unavailable, so position value and profit cannot be shown right now.
        </div>}

        {bots}

        <section className={styles.trades} aria-labelledby="paper-positions-heading">
            <div className={styles.listHeading}>
                <h2 id="paper-positions-heading">Paper positions</h2>
                <span>{positions.length} {positions.length === 1 ? "position" : "positions"}</span>
            </div>
            {valued.length ? <div className={styles.list}>
                {valued.map((position) => {
                    const { title, eventTitle } = label(position.conditionId);
                    const cost = Number(position.cost);
                    return <article className={styles.trade} key={position.assetId}>
                        <div className={styles.tradeTop}>
                            <div className={styles.tradeTitle}>
                                <span className={outcomeClass(position.outcome)}>{position.outcome}</span>
                                <div><h3>{title}</h3><p>{eventTitle}</p></div>
                            </div>
                        </div>
                        <div className={styles.orderDetails}>
                            <div><span>Shares</span><strong>{shares(position.shares)}</strong></div>
                            <div><span>Cost with fees</span><strong>{usd(cost)}</strong></div>
                            <div><span>Market price</span><strong>{position.price === null ? "—" : cents(position.price)}</strong></div>
                            <div><span>Value</span><strong>{position.value === null ? "—" : usd(position.value)}</strong></div>
                            <div><span>Unrealized profit</span><strong>{position.value === null ? "—" : usd(position.value - cost)}</strong></div>
                        </div>
                    </article>;
                })}
            </div> : <p className={styles.empty}>No paper positions yet. <Link href="/dashboard">Open an event</Link>, choose an outcome and select Paper.</p>}
        </section>

        <TrackedTradesSection mode="paper" trades={trackedTrades.map((trade) => {
            const { title, eventTitle } = label(trade.conditionId);
            return {
                id: trade.id,
                orderId: trade.entryOrderId,
                conditionId: trade.conditionId,
                assetId: trade.assetId,
                entryPricePerShare: trade.entryPricePerShare,
                entryShares: trade.entryShares,
                exitProfitMode: trade.exitProfitMode,
                targetProfitPercent: trade.targetProfitPercent,
                targetProfitPricePerShare: trade.targetProfitPricePerShare,
                status: trade.status,
                exitOrderId: trade.exitOrderId,
                createdAt: trade.createdAt.toISOString(),
                closedAt: trade.closedAt?.toISOString() ?? null,
                marketTitle: title,
                eventTitle,
            };
        })} />

        <section className={`${styles.trades} ${styles.trackedSection}`} aria-labelledby="paper-history-heading">
            <div className={styles.listHeading}>
                <h2 id="paper-history-heading">Paper history</h2>
                <span>Latest {orders.length}</span>
            </div>
            {orders.length ? <div className={styles.list}>
                {orders.map((order) => {
                    const { title, eventTitle } = label(order.conditionId);
                    const canTrack = order.side === "buy" && (trackedOrders.has(order.id) || heldAssets.has(order.assetId));
                    return <article className={styles.trade} key={order.id}>
                        <div className={styles.tradeTop}>
                            <div className={styles.tradeTitle}>
                                <span className={outcomeClass(order.outcome)}>{order.outcome}</span>
                                <div><h3>{title}</h3><p>{eventTitle}</p></div>
                            </div>
                            <span className={styles.status}><span />{sideLabels[order.side]}</span>
                        </div>
                        <div className={styles.orderDetails}>
                            <div><span>Shares</span><strong>{shares(order.shares)}</strong></div>
                            <div><span>Average price</span><strong>{cents(Number(order.averagePrice))}</strong></div>
                            <div><span>Trade value</span><strong>{usd(Number(order.value))}</strong></div>
                            <div><span>Fee</span><strong>{usd(Number(order.fee), 5)}</strong></div>
                            {order.realizedProfit !== null && <div><span>Profit after fees</span><strong>{usd(Number(order.realizedProfit))}</strong></div>}
                        </div>
                        {canTrack && <div className={styles.paperTrack}>
                            <TrackPolymarketTradeButton mode="paper" orderId={order.id} alreadyTracked={trackedOrders.has(order.id)} />
                        </div>}
                        <footer className={styles.tradeFooter}><span>{date(order.createdAt)}</span></footer>
                    </article>;
                })}
            </div> : <p className={styles.empty}>Your paper buys, bot sells and settlements will appear here.</p>}
        </section>

        <p className={styles.paperLimits}>
            Paper orders fill against the real order book and include Polymarket&apos;s taker fees. They do not use up real
            liquidity, and matching delays and fee rebates are not simulated, so live results can be worse.
        </p>
        <ResetPaperAccount startingBalance={overview.startingBalance} />
    </>;
}
