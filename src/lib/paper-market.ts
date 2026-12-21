import type { Market } from "@polymarket/client";

/** Final payout per share for each outcome token, or null until the market has a final result. */
export function getResolvedPayouts(market: Pick<Market, "state" | "resolution" | "outcomes">): Map<string, string> | null {
    const { umaResolutionStatus, resolutionStatus } = market.resolution;
    const resolved = String(umaResolutionStatus) === "resolved"
        || String(umaResolutionStatus) === "settled"
        || String(resolutionStatus) === "resolved";
    if (!market.state.closed || !resolved) return null;

    const { yes, no } = market.outcomes;
    if (!yes.tokenId || !no.tokenId || yes.price == null || no.price == null) return null;
    const yesPayout = Number(yes.price);
    const noPayout = Number(no.price);
    // Final prices are 1 and 0, or an even split. Anything else is still a trading price.
    const isFinal = (yesPayout === 1 && noPayout === 0)
        || (yesPayout === 0 && noPayout === 1)
        || (yesPayout === 0.5 && noPayout === 0.5);
    return isFinal ? new Map<string, string>([[yes.tokenId, yes.price], [no.tokenId, no.price]]) : null;
}
