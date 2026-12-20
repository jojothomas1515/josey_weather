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

export type TakeProfitRule =
    | { exitProfitMode: "percentage"; targetProfitPercent: number }
    | { exitProfitMode: "price_per_share"; targetProfitPricePerShare: number };

/** The target price a rule gives for one buy, or null if it is not a possible price. */
export function targetPriceForRule(entryPrice: number, rule: TakeProfitRule): number | null {
    return getTakeProfitTarget(
        entryPrice,
        rule.exitProfitMode,
        rule.exitProfitMode === "percentage" ? rule.targetProfitPercent : null,
        rule.exitProfitMode === "price_per_share" ? rule.targetProfitPricePerShare : null,
    );
}

/** The columns that store a rule. Both the live and paper tables use them. */
export function takeProfitColumns(rule: TakeProfitRule) {
    return {
        exitProfitMode: rule.exitProfitMode,
        targetProfitPercent: rule.exitProfitMode === "percentage" ? String(rule.targetProfitPercent) : null,
        targetProfitPricePerShare: rule.exitProfitMode === "price_per_share" ? String(rule.targetProfitPricePerShare) : null,
    };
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
