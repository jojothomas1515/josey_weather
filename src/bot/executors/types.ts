export type BotMode = "paper" | "live";

export type WatchedTrade = {
    id: string;
    assetId: string;
    conditionId: string;
    entryShares: string;
    createdAt: Date;
    targetPrice: number | null;
};

/**
 * done: stop watching this trade.
 * retry: keep watching it and try again on a later price.
 * blocked: the result is unknown, so stop selling this outcome until someone reviews it.
 */
export type CloseOutcome = "done" | "retry" | "blocked";

/** Loads and closes trades for one user in one mode. The bot decides when to call it. */
export type TradeExecutor = {
    /** Finishes work left over from an earlier run and returns the outcomes that must not be sold. */
    reconcile: () => Promise<string[]>;
    listTracking: () => Promise<WatchedTrade[]>;
    /** Removes targets whose shares were sold elsewhere or whose market has ended. Called about once a minute. */
    removeOutdated?: () => Promise<void>;
    close: (trade: WatchedTrade, minimumPrice: number, signal: AbortSignal) => Promise<CloseOutcome>;
};
