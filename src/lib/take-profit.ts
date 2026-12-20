export function getTakeProfitTarget(
    entryPrice: number,
    mode: "percentage" | "price_per_share",
    targetProfitPercent: number | null,
    targetProfitPricePerShare: number | null,
): number | null {
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) return null;
    if (mode === "percentage" && (targetProfitPercent === null || !Number.isFinite(targetProfitPercent))) return null;
    if (mode === "price_per_share" && (targetProfitPricePerShare === null || !Number.isFinite(targetProfitPricePerShare))) return null;
    const target = mode === "percentage"
        ? entryPrice * (1 + (targetProfitPercent ?? Number.NaN) / 100)
        : targetProfitPricePerShare ?? Number.NaN;

    return Number.isFinite(target) && target > 0 && target <= 1 ? target : null;
}

/** Works out the target price for a saved trade, whose numbers are stored as text. */
export function targetPriceForTrade(trade: {
    entryPricePerShare: string;
    exitProfitMode: "percentage" | "price_per_share";
    targetProfitPercent: string | null;
    targetProfitPricePerShare: string | null;
}): number | null {
    return getTakeProfitTarget(
        Number(trade.entryPricePerShare),
        trade.exitProfitMode,
        trade.targetProfitPercent == null ? null : Number(trade.targetProfitPercent),
        trade.targetProfitPricePerShare == null ? null : Number(trade.targetProfitPricePerShare),
    );
}
