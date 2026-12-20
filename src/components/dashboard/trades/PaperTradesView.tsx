import type { ReactNode } from "react";
import Link from "next/link";
import type { Market } from "@polymarket/client";
import db from "@/lib/drizzle";
import { formatUsd } from "@/lib/format-usd";
import { getPaperOverview, isBotSale } from "@/lib/paper-account";
import { openTargetShares } from "@/lib/position-buys";
import type { TradesTab } from "@/lib/trades-url";
import publicClient from "@/services/polymarket";
import { LivePricesProvider } from "@/components/dashboard/trades/LivePrices";
import MarketTitle from "@/components/dashboard/trades/MarketTitle";
import OpenPositions, { type OpenPosition } from "@/components/dashboard/trades/OpenPositions";
import PaperSummary from "@/components/dashboard/trades/PaperSummary";
import ResetPaperAccount from "@/components/dashboard/trades/ResetPaperAccount";
import TrackPolymarketTradeButton from "@/components/dashboard/trades/TrackPolymarketTradeButton";
import TrackedTradesSection from "@/components/dashboard/trades/TrackedTradesSection";
import styles from "@/app/dashboard/trades/Trades.module.css";

const sideLabels = { buy: "Buy", sell: "Exit", settlement: "Settled" } as const;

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
export default async function PaperTradesView({ userId, tab, bots }: { userId: string; tab: TradesTab; bots: ReactNode }) {
    const overview = await getPaperOverview(db, userId);
    const { positions, orders, trackedTrades } = overview;
    const conditionIds = [...positions, ...orders, ...trackedTrades].map((row) => row.conditionId);
    const markets = await publicClient.getMarketsByConditionIds(conditionIds).catch(() => []);
    const marketsById = new Map<string | null, Market>(markets.map((market) => [market.conditionId ?? null, market]));
    const label = (conditionId: string) => {
        const market = marketsById.get(conditionId);
        return {
            title: market?.groupItemTitle || market?.question || `Market ${conditionId.slice(0, 10)}…`,
            eventSlug: market?.events[0]?.slug ?? null,
            eventTitle: market?.events[0]?.title ?? `Condition ${conditionId.slice(0, 12)}…`,
        };
    };

    const targetedShares = openTargetShares(trackedTrades);
    const openPositions = positions.map((position): OpenPosition => ({
        assetId: position.assetId,
        outcome: position.outcome,
        ...label(position.conditionId),
        shares: position.shares,
        cost: position.cost,
        targetedShares: targetedShares.get(position.assetId) ?? 0,
        price: currentPrice(marketsById.get(position.conditionId), position.assetId),
    }));
    const trackedOrders = new Set(trackedTrades.map((trade) => trade.entryOrderId));
    const heldAssets = new Set(positions.map((position) => position.assetId));

    const targets = <TrackedTradesSection mode="paper" tab={tab} trades={trackedTrades.map((trade) => {
        const { title, eventTitle, eventSlug } = label(trade.conditionId);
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
            eventSlug,
        };
    })} />;

    if (tab === "history") return <>
        <section className={styles.trades} aria-labelledby="paper-history-heading">
            <div className={styles.listHeading}>
                <h2 id="paper-history-heading">Paper history</h2>
                <span>Latest {orders.length}</span>
            </div>
            {orders.length ? <div className={styles.list}>
                {orders.map((order) => {
                    const { title, eventTitle, eventSlug } = label(order.conditionId);
                    const canTrack = order.side === "buy" && (trackedOrders.has(order.id) || heldAssets.has(order.assetId));
                    return <article className={styles.trade} key={order.id}>
                        <div className={styles.tradeTop}>
                            <div className={styles.tradeTitle}>
                                <span className={outcomeClass(order.outcome)}>{order.outcome}</span>
                                <div><MarketTitle title={title} eventSlug={eventSlug} /><p>{eventTitle}</p></div>
                            </div>
                            <span className={styles.status}><span />{isBotSale(order) ? "Bot sell" : sideLabels[order.side]}</span>
                        </div>
                        <div className={styles.orderDetails}>
                            <div><span>Shares</span><strong>{shares(order.shares)}</strong></div>
                            <div><span>Average price</span><strong>{cents(Number(order.averagePrice))}</strong></div>
                            <div><span>Trade value</span><strong>{formatUsd(Number(order.value))}</strong></div>
                            <div><span>Fee</span><strong>{formatUsd(Number(order.fee), 5)}</strong></div>
                            {order.realizedProfit !== null && <div><span>Profit after fees</span><strong>{formatUsd(Number(order.realizedProfit))}</strong></div>}
                        </div>
                        {canTrack && <div className={styles.paperTrack}>
                            <TrackPolymarketTradeButton mode="paper" source={{ orderId: order.id }} alreadyTracked={trackedOrders.has(order.id)} />
                        </div>}
                        <footer className={styles.tradeFooter}><span>{date(order.createdAt)}</span></footer>
                    </article>;
                })}
            </div> : <p className={styles.empty}>Your paper buys, sells and settlements will appear here.</p>}
        </section>
        {targets}
    </>;

    return <LivePricesProvider assetIds={openPositions.map((position) => position.assetId)}>
        <PaperSummary cash={overview.cash} startingBalance={overview.startingBalance} feesPaid={overview.feesPaid} positions={openPositions} />

        {bots}

        <OpenPositions
            mode="paper"
            heading="Paper positions"
            positions={openPositions}
            empty={<>No paper positions yet. <Link href="/dashboard">Open an event</Link>, choose an outcome and select Paper.</>}
        />

        {targets}

        <p className={styles.paperLimits}>
            Paper buys and bot sells fill against the real order book, and Exit sells at the current market price. All include
            Polymarket&apos;s taker fees. They do not use up real
            liquidity, and matching delays and fee rebates are not simulated, so live results can be worse.
        </p>
        <ResetPaperAccount startingBalance={overview.startingBalance} />
    </LivePricesProvider>;
}
