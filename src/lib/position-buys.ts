/** The smallest amount Polymarket can sell. Less than this is not worth a target. */
const MIN_SHARES = 0.01;

type Target = { assetId: string; entryShares: string; status: string };

/** Shares with a target that has not finished yet, by outcome. */
export function openTargetShares(targets: readonly Target[]): Map<string, number> {
    const shares = new Map<string, number>();
    for (const target of targets) {
        if (target.status === "closed") continue;
        shares.set(target.assetId, (shares.get(target.assetId) ?? 0) + Number(target.entryShares));
    }
    return shares;
}

/** "all" when targets cover the whole position, "some" when part of it still has none. */
export function targetCoverage(held: number, targeted: number): "none" | "some" | "all" {
    if (targeted <= 0) return "none";
    return held - targeted < MIN_SHARES ? "all" : "some";
}

/**
 * Picks the buys that make up the shares still held. `buys` must be newest first: older buys are assumed
 * to have been sold first. A buy only partly held is given its remaining shares.
 * `targetStatus` is the status of the buy's target, if it has one.
 */
export function buysStillHeld<T extends { shares: string; targetStatus?: string }>(
    held: number,
    buys: readonly T[],
): { buy: T; shares: string }[] {
    const picked: { buy: T; shares: string }[] = [];
    let remaining = held;
    for (const buy of buys) {
        // These shares have already been sold.
        if (buy.targetStatus === "closed") continue;
        if (!(remaining >= MIN_SHARES)) break;
        const bought = Number(buy.shares);
        picked.push({ buy, shares: bought <= remaining ? buy.shares : remaining.toFixed(6) });
        remaining -= bought;
    }
    return picked;
}

/** The buys still held that have no target yet. */
export function buysToTrack<T extends { shares: string; targetStatus?: string }>(held: number, buys: readonly T[]) {
    return buysStillHeld(held, buys).filter(({ buy }) => buy.targetStatus === undefined);
}
