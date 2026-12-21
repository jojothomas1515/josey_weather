import type { BookLevel } from "@/lib/paper-fill";

const FLOAT_TOLERANCE = 1e-6;

/** Polymarket sells in steps of 0.01 shares. Rounds down, so it never asks for more than is held. */
export function sellableShares(held: number): number {
    return Number.isFinite(held) && held > 0 ? Math.floor(held * 100 + FLOAT_TOLERANCE) / 100 : 0;
}

/** How many shares buyers currently want at `minPrice` or better. */
export function sharesWantedAt(bids: readonly BookLevel[], minPrice: number): number {
    return bids.reduce((total, bid) =>
        Number(bid.price) >= minPrice - FLOAT_TOLERANCE ? total + Number(bid.size) : total, 0);
}

/** The highest minimum price at which every share would sell now, or null if there are not enough buyers. */
export function priceToSellAll(bids: readonly BookLevel[], shares: number): number | null {
    let remaining = shares;
    for (const bid of [...bids].sort((a, b) => Number(b.price) - Number(a.price))) {
        remaining -= Number(bid.size);
        if (remaining <= FLOAT_TOLERANCE) return Number(bid.price);
    }
    return null;
}
