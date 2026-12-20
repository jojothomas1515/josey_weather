'use client';

import { useState, type ReactNode } from "react";
import { formatUsd } from "@/lib/format-usd";
import { targetCoverage } from "@/lib/position-buys";
import ExitLivePosition from "@/components/dashboard/trades/ExitLivePosition";
import ExitPaperPosition from "@/components/dashboard/trades/ExitPaperPosition";
import TrackPolymarketTradeButton from "@/components/dashboard/trades/TrackPolymarketTradeButton";
import { useLivePrices } from "@/components/dashboard/trades/LivePrices";
import MarketTitle from "@/components/dashboard/trades/MarketTitle";
import styles from "@/app/dashboard/trades/Trades.module.css";

export type OpenPosition = {
    assetId: string;
    outcome: string;
    title: string;
    eventTitle: string;
    eventSlug: string | null;
    shares: string;
    /** What the shares cost, including fees. */
    cost: string;
    /** The price when the page loaded, used until the live one arrives. */
    price: number | null;
    /** Shares that already have an unfinished take-profit target. */
    targetedShares: number;
    /** The market has a final result, so its price no longer moves. */
    resolved?: boolean;
};

export default function OpenPositions({ mode, heading, positions, empty }: {
    mode: "live" | "paper";
    heading: string;
    positions: OpenPosition[];
    empty: ReactNode;
}) {
    const { prices, connected } = useLivePrices();
    // Kept here because a sold position's own card disappears.
    const [soldMessage, setSoldMessage] = useState("");

    return <section className={`${styles.trades} ${styles.positionsSection}`} aria-labelledby="positions-heading">
        <div className={styles.listHeading}>
            <h2 id="positions-heading">{heading}</h2>
            <span>
                {positions.length > 0 && <>{connected ? "Live prices" : "Connecting to live prices…"} · </>}
                {positions.length} {positions.length === 1 ? "position" : "positions"}
            </span>
        </div>
        <p className={styles.soldMessage} role="status">{soldMessage}</p>
        {positions.length ? <div className={styles.list}>
            {positions.map((position) => {
                const price = position.resolved ? position.price : prices[position.assetId] ?? position.price;
                const value = price === null ? null : price * Number(position.shares);
                const cost = Number(position.cost);
                const outcome = position.outcome.toLowerCase();
                const label = `${position.outcome} on ${position.title}`;
                const coverage = targetCoverage(Number(position.shares), position.targetedShares);
                return <article className={styles.trade} key={position.assetId}>
                    <div className={styles.tradeTop}>
                        <div className={styles.tradeTitle}>
                            <span className={`${styles.outcome} ${outcome === "yes" ? styles.yes : outcome === "no" ? styles.no : ""}`}>{position.outcome}</span>
                            <div>
                                <MarketTitle title={position.title} eventSlug={position.eventSlug} />
                                <p>{position.eventTitle}</p>
                            </div>
                        </div>
                        {position.resolved && <span className={styles.status}><span />Resolved</span>}
                    </div>
                    <div className={styles.orderDetails}>
                        <div><span>Shares</span><strong>{Number(position.shares).toLocaleString("en", { maximumFractionDigits: 2 })}</strong></div>
                        <div><span>Cost with fees</span><strong>{formatUsd(cost)}</strong></div>
                        <div><span>Market price</span><strong>{price === null ? "—" : `${(price * 100).toFixed(2)}¢`}</strong></div>
                        <div><span>Value</span><strong>{value === null ? "—" : formatUsd(value)}</strong></div>
                        <div><span>Unrealized profit</span><strong>{value === null ? "—" : formatUsd(value - cost)}</strong></div>
                    </div>
                    {!position.resolved && <div className={styles.positionActions}>
                        {mode === "paper"
                            ? <ExitPaperPosition assetId={position.assetId} label={label} onSold={setSoldMessage} />
                            : <ExitLivePosition
                                assetId={position.assetId}
                                label={label}
                                held={Number(position.shares)}
                                onSold={setSoldMessage}
                            />}
                        <TrackPolymarketTradeButton
                            mode={mode}
                            source={{ assetId: position.assetId, label, partlyTracked: coverage === "some" }}
                            alreadyTracked={coverage === "all"}
                        />
                    </div>}
                </article>;
            })}
        </div> : <p className={styles.empty}>{empty}</p>}
    </section>;
}
