import Link from "next/link";
import { redirect } from "next/navigation";
import { listBotsForUser } from "@/bot/control";
import { getActivePolymarketOrdersForUser, getPolymarketAccountStatus, getRecentFilledBuyOrdersForUser } from "@/lib/polymarket-account";
import { getCurrentSession } from "@/lib/get-current-session";
import { getTrackedTradesForUser } from "@/lib/tracked-trades";
import publicClient from "@/services/polymarket";
import BotsSection from "@/components/dashboard/trades/BotsSection";
import CancelOrderButton from "@/components/dashboard/trades/CancelOrderButton";
import TrackPolymarketTradeButton from "@/components/dashboard/trades/TrackPolymarketTradeButton";
import TrackedTradesSection from "@/components/dashboard/trades/TrackedTradesSection";
import styles from "./Trades.module.css";

function numeric(value: string) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function formatNumber(value: number) {
    return value.toLocaleString("en", { maximumFractionDigits: 2 });
}

function formatPrice(value: string) {
    const price = Number(value);
    return Number.isFinite(price) ? `${(price * 100).toFixed(2)}¢` : "—";
}

function formatDate(value: string) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Unknown date";
    return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

async function getMarketLabels(conditionIds: string[]) {
    const labels = new Map<string, { title: string; eventTitle: string | null; slug: string | null }>();
    const uniqueIds = [...new Set(conditionIds)];
    const batches: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += 50) {
        batches.push(uniqueIds.slice(index, index + 50));
    }

    const pages = await Promise.all(batches.map(async (ids) => {
        try {
            return await publicClient.client.listMarkets({ conditionIds: ids, pageSize: ids.length }).firstPage();
        } catch {
            return null;
        }
    }));

    for (const page of pages) {
        for (const market of page?.items ?? []) {
            if (!market.conditionId) continue;
            labels.set(market.conditionId, {
                title: market.groupItemTitle || market.question || "Polymarket market",
                eventTitle: market.events[0]?.title ?? null,
                slug: market.slug ?? null,
            });
        }
    }

    return labels;
}

export default async function TradesPage() {
    const session = await getCurrentSession();
    if (!session) redirect("/login");

    const [result, trackedTrades, filledBuyOrders, bots, accountStatus] = await Promise.all([
        getActivePolymarketOrdersForUser(session.user.id),
        getTrackedTradesForUser(session.user.id),
        getRecentFilledBuyOrdersForUser(session.user.id),
        listBotsForUser(session.user.id),
        getPolymarketAccountStatus(session.user.id),
    ]);
    const orders = result.status === "ready" ? result.orders : [];
    const openOrderIds = new Set(orders.map((order) => order.id));
    const trackableFilledBuys = filledBuyOrders.filter((order) => !openOrderIds.has(order.orderId));
    const marketLabels = await getMarketLabels([
        ...orders.map((order) => order.conditionId),
        ...trackedTrades.map((trade) => trade.conditionId),
        ...trackableFilledBuys.map((order) => order.conditionId),
    ]);
    const trackedOrderIds = new Set(trackedTrades.map((trade) => trade.orderId));
    const trades = [...orders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const filledShares = trades.reduce((sum, order) => sum + numeric(order.sizeMatched), 0);
    const remainingShares = trades.reduce((sum, order) =>
        sum + Math.max(0, numeric(order.originalSize) - numeric(order.sizeMatched)), 0);
    const openValue = trades.reduce((sum, order) => {
        const remaining = Math.max(0, numeric(order.originalSize) - numeric(order.sizeMatched));
        return sum + remaining * numeric(order.price);
    }, 0);

    return <main className={styles.page}>
        <header className={styles.heading}>
            <div>
                <p className={styles.eyebrow}>Portfolio</p>
                <h1>Trades</h1>
                <p>Open orders and saved take-profit targets for your Polymarket account.</p>
            </div>
            <span className={styles.accountBadge}><span />Live account</span>
        </header>

        {result.status === "not-configured" && <div className={styles.notice}>
            Connect Polymarket in Settings to see active orders. <Link href="/dashboard/settings">Open settings</Link>
        </div>}
        {result.status === "signer-required" && <div className={styles.notice}>
            Add a wallet signing key in Polymarket Settings to load active orders. <Link href="/dashboard/settings">Open settings</Link>
        </div>}
        {result.status === "unavailable" && <div className={styles.notice} role="alert">
            Polymarket could not return your open orders. Refresh the page and try again.
        </div>}
        {result.status === "ready" && result.limitReached && <div className={styles.notice} role="status">
            Polymarket limited the order history response, so this list may not include every open order.
        </div>}

        <section className={styles.stats} aria-label="Trade summary">
            <div><span>Open orders</span><strong>{trades.length}</strong></div>
            <div><span>Shares filled</span><strong>{formatNumber(filledShares)}</strong></div>
            <div><span>Shares remaining</span><strong>{formatNumber(remainingShares)}</strong></div>
            <div><span>Open order value</span><strong>${openValue.toFixed(2)}</strong></div>
        </section>

        <BotsSection bots={bots} canStart={accountStatus.hasApiCredentials && accountStatus.hasSignerKey} />

        <section className={styles.trades} aria-labelledby="ongoing-heading">
            <div className={styles.listHeading}>
                <h2 id="ongoing-heading">Active orders</h2>
                <span>{trades.length} {trades.length === 1 ? "order" : "orders"}</span>
            </div>
            {trades.length ? <div className={styles.list}>
                {trades.map((order) => {
                    const originalSize = numeric(order.originalSize);
                    const filled = numeric(order.sizeMatched);
                    const remaining = Math.max(0, originalSize - filled);
                    const fillPercent = originalSize > 0 ? Math.min(100, (filled / originalSize) * 100) : 0;
                    const market = marketLabels.get(order.conditionId);
                    const outcomeClass = order.outcome.toLowerCase() === "yes" ? styles.yes
                        : order.outcome.toLowerCase() === "no" ? styles.no
                            : "";
                    const title = market?.title ?? `Market ${order.conditionId.slice(0, 10)}…`;

                    return <article className={styles.trade} key={order.id}>
                        <div className={styles.tradeTop}>
                            <div className={styles.tradeTitle}>
                                <span className={`${styles.outcome} ${outcomeClass}`}>{order.outcome}</span>
                                <div>
                                    {market?.slug
                                        ? <h3><Link href={`/dashboard/event/${market.slug}`}>{title}</Link></h3>
                                        : <h3>{title}</h3>}
                                    <p>{market?.eventTitle ?? `Condition ${order.conditionId.slice(0, 12)}…`}</p>
                                </div>
                            </div>
                            <span className={styles.status}><span />{order.status}</span>
                        </div>

                        <div className={styles.progressBlock}>
                            <div className={styles.progressMeta}><span>Fill progress</span><strong>{fillPercent.toFixed(0)}%</strong></div>
                            <div className={styles.progressTrack} role="progressbar" aria-valuenow={fillPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Order fill progress"><span style={{ width: `${fillPercent}%` }} /></div>
                        </div>

                        <div className={styles.orderDetails}>
                            <div><span>Side</span><strong>{order.side}</strong></div>
                            <div><span>Limit price</span><strong>{formatPrice(order.price)}</strong></div>
                            <div><span>Order size</span><strong>{formatNumber(originalSize)} shares</strong></div>
                            <div><span>Filled</span><strong>{formatNumber(filled)} shares</strong></div>
                            <div><span>Remaining</span><strong>{formatNumber(remaining)} shares</strong></div>
                            <div><span>Order type</span><strong>{order.orderType}</strong></div>
                        </div>

                        <CancelOrderButton orderId={order.id} orderLabel={`${order.outcome} on ${title}`} />

                        <footer className={styles.tradeFooter}>
                            <span>Placed {formatDate(order.createdAt)}</span>
                            {order.expiresAt && <span>Expires {formatDate(order.expiresAt)}</span>}
                        </footer>
                    </article>;
                })}
            </div> : result.status === "ready" ? <p className={styles.empty}>There are no active orders on this Polymarket account.</p> : null}
        </section>

        <section className={styles.trades} aria-labelledby="filled-buys-heading">
            <div className={styles.listHeading}>
                <h2 id="filled-buys-heading">Recent filled buy orders</h2>
                <span>{trackableFilledBuys.length} {trackableFilledBuys.length === 1 ? "order" : "orders"}</span>
            </div>
            {trackableFilledBuys.length ? <div className={styles.list}>
                {trackableFilledBuys.map((order) => {
                    const market = marketLabels.get(order.conditionId);
                    return <article className={styles.trade} key={order.orderId}>
                        <div className={styles.tradeTop}>
                            <div className={styles.tradeTitle}>
                                <span className={`${styles.outcome} ${styles.yes}`}>{order.outcome}</span>
                                <div>
                                    <h3>{market?.title ?? `Market ${order.conditionId.slice(0, 10)}…`}</h3>
                                    <p>{market?.eventTitle ?? `Condition ${order.conditionId.slice(0, 12)}…`}</p>
                                </div>
                            </div>
                            <span className={styles.status}><span />Filled</span>
                        </div>
                        <div className={styles.orderDetails}>
                            <div><span>Average fill price</span><strong>{formatPrice(order.averagePrice)}</strong></div>
                            <div><span>Filled shares</span><strong>{formatNumber(numeric(order.filledShares))}</strong></div>
                            <div><span>Outcome token</span><strong title={order.assetId}>{order.assetId.slice(0, 12)}…</strong></div>
                            <div><span>Order ID</span><strong title={order.orderId}>{order.orderId.slice(0, 12)}…</strong></div>
                        </div>
                        <TrackPolymarketTradeButton
                            orderId={order.orderId}
                            alreadyTracked={trackedOrderIds.has(order.orderId)}
                        />
                        <footer className={styles.tradeFooter}>
                            <span>Last filled {formatDate(order.lastFilledAt)}</span>
                        </footer>
                    </article>;
                })}
            </div> : <p className={styles.empty}>No recent filled buy orders are available to track.</p>}
        </section>

        <TrackedTradesSection trades={trackedTrades.map((trade) => {
            const market = marketLabels.get(trade.conditionId);
            return {
                id: trade.id,
                orderId: trade.orderId,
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
                marketTitle: market?.title ?? `Market ${trade.conditionId.slice(0, 10)}…`,
                eventTitle: market?.eventTitle ?? `Condition ${trade.conditionId.slice(0, 12)}…`,
            };
        })} />
    </main>;
}
