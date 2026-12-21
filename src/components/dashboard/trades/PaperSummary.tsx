'use client';

import { formatUsd } from "@/lib/format-usd";
import { useLivePrices } from "@/components/dashboard/trades/LivePrices";
import type { OpenPosition } from "@/components/dashboard/trades/OpenPositions";
import styles from "@/app/dashboard/trades/Trades.module.css";

export default function PaperSummary({ cash, startingBalance, feesPaid, positions }: {
    cash: string;
    startingBalance: string;
    feesPaid: string;
    positions: OpenPosition[];
}) {
    const { prices } = useLivePrices();
    let positionValue: number | null = 0;
    for (const { assetId, price: loadedPrice, shares } of positions) {
        const price = prices[assetId] ?? loadedPrice;
        positionValue = price === null || positionValue === null ? null : positionValue + price * Number(shares);
    }
    const profit = positionValue === null ? null : Number(cash) + positionValue - Number(startingBalance);

    return <>
        <section className={styles.stats} aria-label="Paper account summary">
            <div><span>Paper cash</span><strong>{formatUsd(Number(cash))}</strong></div>
            <div><span>Position value</span><strong>{positionValue === null ? "—" : formatUsd(positionValue)}</strong></div>
            <div><span>Fees paid</span><strong>{formatUsd(Number(feesPaid), 5)}</strong></div>
            <div><span>Profit after fees</span><strong>{profit === null ? "—" : formatUsd(profit)}</strong></div>
        </section>
        {positionValue === null && <div className={styles.notice} role="status">
            Some market prices are unavailable, so position value and profit cannot be shown right now.
        </div>}
    </>;
}
