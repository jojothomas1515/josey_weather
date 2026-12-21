"use server";

import { revalidatePath } from "next/cache";
import db from "@/lib/drizzle";
import { getCurrentSession } from "@/lib/get-current-session";
import { displayPrice, quoteUpdates } from "@/lib/market-price";
import { exitPaperPosition as sellPosition, getPaperBuyOrder, recordPaperBuy, resetPaperAccount as resetAccount, stopTrackingPaperTrade as stopTracking, trackPaperOrder, trackPaperPosition as trackPosition } from "@/lib/paper-account";
import { fromMicro, resolveFeeTerms, sharesToUsd, simulateBuy, toMicro } from "@/lib/paper-fill";
import { targetPriceForRule } from "@/lib/take-profit";
import publicClient from "@/services/polymarket";
import { ExitPaperPositionSchema, PaperOrderIdSchema, PlacePaperOrderSchema, ResetPaperAccountSchema } from "@/validators/paper.validator";
import { StopTrackingTradeSchema, TrackPolymarketTradeSchema, TrackPositionSchema } from "@/validators/tracked-trade.validator";

export type PaperActionState = {
    status: "idle" | "success" | "error" | "setup-required";
    message: string;
};

const failure = (message: string): PaperActionState => ({ status: "error", message });

function formatUsd(value: string) {
    return `$${Number(value).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 5 })}`;
}

export async function placePaperOrder(_previousState: PaperActionState, formData: FormData): Promise<PaperActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return failure("Sign in again before placing a paper order.");

    const parsed = PlacePaperOrderSchema.safeParse({
        requestId: formData.get("requestId"),
        marketId: formData.get("marketId"),
        assetId: formData.get("assetId"),
        outcome: formData.get("outcome"),
        amountMode: formData.get("amountMode"),
        amount: formData.get("amount"),
    });
    if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Enter a valid order amount.");
    const { requestId, marketId, assetId, amountMode } = parsed.data;

    try {
        const [market, book] = await Promise.all([
            publicClient.client.fetchMarket({ id: marketId }),
            publicClient.getOrderBook(assetId),
        ]);
        const outcome = market.outcomes[parsed.data.outcome];
        if (!market.conditionId || outcome.tokenId !== assetId) return failure("The selected outcome is no longer available.");
        if (market.state.closed || market.state.acceptingOrders === false) return failure("This market is no longer accepting orders.");
        const fees = resolveFeeTerms(market.trading);
        if (!fees) return failure("This market's fees are unavailable right now, so the paper order was not filled.");

        const amount = toMicro(parsed.data.amount);
        const usd = amount === null ? null : amountMode === "shares" ? sharesToUsd(book.asks, amount) : amount;
        const fill = usd === null ? null : simulateBuy({ asks: book.asks, usd, fees });
        if (!fill) return failure("There are not enough shares for sale to fill this whole order.");

        const result = await recordPaperBuy(db, {
            userId, requestId, conditionId: market.conditionId, assetId, outcome: outcome.label, fill, fees,
        });
        if (result.kind === "insufficient-cash") {
            return failure(`This order costs ${formatUsd(result.cost)} with fees, and your paper balance is ${formatUsd(result.cash)}.`);
        }

        // The layout too: its header shows the paper balance.
        revalidatePath("/dashboard", "layout");
        const { order } = result;
        const total = fromMicro((toMicro(order.value) ?? BigInt(0)) + (toMicro(order.fee) ?? BigInt(0)));
        return {
            status: "success",
            message: `Paper order filled: ${Number(order.shares).toLocaleString("en", { maximumFractionDigits: 2 })} shares at ${(Number(order.averagePrice) * 100).toFixed(2)}¢. Fee ${formatUsd(order.fee)}, total ${formatUsd(total)}.`,
        };
    } catch {
        return failure("Could not fill this paper order. The market data may be unavailable.");
    }
}

/** Sells a whole paper position at the current market price, the same one the Trades page shows. */
export async function exitPaperPosition(_previousState: PaperActionState, formData: FormData): Promise<PaperActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return failure("Sign in again before exiting a position.");

    const parsed = ExitPaperPositionSchema.safeParse({ assetId: formData.get("assetId") });
    if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Choose a position to exit.");
    const { assetId } = parsed.data;

    try {
        const book = await publicClient.getOrderBook(assetId);
        const [market] = await publicClient.getMarketsByConditionIds([book.conditionId]);
        if (!market || market.state.closed || market.state.acceptingOrders === false) {
            return failure("This market is no longer trading. Your shares are paid out once it has a final result.");
        }
        const fees = resolveFeeTerms(market.trading);
        if (!fees) return failure("This market's fees are unavailable right now, so nothing was sold.");
        const price = quoteUpdates({ type: "book", payload: book })
            .map((quote) => displayPrice({ bid: null, ask: null, lastTrade: null, ...quote }))[0] ?? null;
        if (price === null || price <= 0 || price >= 1) {
            return failure("This outcome has no market price right now, so nothing was sold.");
        }

        const order = await sellPosition(db, { userId, assetId, price, fees });
        // The layout too: its header shows the paper balance. Refresh even if the position was already gone.
        revalidatePath("/dashboard", "layout");
        if (!order) return failure("You no longer hold this position.");
        const received = fromMicro((toMicro(order.value) ?? BigInt(0)) - (toMicro(order.fee) ?? BigInt(0)));
        return {
            status: "success",
            message: `Sold ${Number(order.shares).toLocaleString("en", { maximumFractionDigits: 2 })} paper shares at ${(Number(order.averagePrice) * 100).toFixed(2)}¢. You received ${formatUsd(received)} after a ${formatUsd(order.fee)} fee.`,
        };
    } catch {
        return failure("Could not exit this position. The market data may be unavailable.");
    }
}

export async function trackPaperTrade(_previousState: PaperActionState, formData: FormData): Promise<PaperActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return failure("Sign in again to track this trade.");

    const parsed = TrackPolymarketTradeSchema.safeParse({
        orderId: formData.get("orderId"),
        exitProfitMode: formData.get("exitProfitMode"),
        targetProfitPercent: formData.get("targetProfitPercent"),
        targetProfitPricePerShare: formData.get("targetProfitPricePerShare"),
    });
    if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Check the take-profit settings.");
    const target = parsed.data;
    if (!PaperOrderIdSchema.safeParse(target.orderId).success) return failure("Choose a paper order to track.");

    try {
        const order = await getPaperBuyOrder(db, userId, target.orderId);
        if (!order) return failure("This paper order was not found.");
        if (targetPriceForRule(Number(order.averagePrice), target) === null) return failure("This take-profit target is above the maximum outcome price of $1.");

        const result = await trackPaperOrder(db, userId, order.id, target);
        if (result === "not-held") return failure("You no longer hold these paper shares.");
        if (result === "already-tracked") return failure("This paper order is already tracked.");
        revalidatePath("/dashboard/trades");
        return { status: "success", message: "Paper take-profit target saved." };
    } catch {
        return failure("Could not save this paper target. Try again.");
    }
}

/** Sets a take-profit target on every buy in an open paper position that has none yet. */
export async function trackPaperPosition(_previousState: PaperActionState, formData: FormData): Promise<PaperActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return failure("Sign in again to track this position.");

    const parsed = TrackPositionSchema.safeParse({
        assetId: formData.get("assetId"),
        exitProfitMode: formData.get("exitProfitMode"),
        targetProfitPercent: formData.get("targetProfitPercent"),
        targetProfitPricePerShare: formData.get("targetProfitPricePerShare"),
    });
    if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Check the take-profit settings.");

    try {
        const result = await trackPosition(db, userId, parsed.data.assetId, parsed.data);
        if (result === "not-held") return failure("You no longer hold this position.");
        if (result === "above-maximum") return failure("This take-profit target is above the maximum outcome price of $1.");
        if (result === 0) return failure("Every buy in this position is already tracked.");
        revalidatePath("/dashboard/trades");
        return { status: "success", message: "Paper take-profit target saved." };
    } catch {
        return failure("Could not save this paper target. Try again.");
    }
}

export async function stopTrackingPaperTrade(_previousState: PaperActionState, formData: FormData): Promise<PaperActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return failure("Sign in again to stop tracking this trade.");

    const parsed = StopTrackingTradeSchema.safeParse({ tradeId: formData.get("tradeId") });
    if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Choose a tracked trade to stop.");

    try {
        const stopped = await stopTracking(db, userId, parsed.data.tradeId);
        revalidatePath("/dashboard/trades");
        return stopped
            ? { status: "success", message: "Stopped tracking. You still hold the shares." }
            : failure("This trade was already sold or is no longer tracked.");
    } catch {
        return failure("Could not stop tracking this trade. Try again.");
    }
}

export async function resetPaperAccount(_previousState: PaperActionState, formData: FormData): Promise<PaperActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return failure("Sign in again to reset your paper account.");

    const parsed = ResetPaperAccountSchema.safeParse({ startingBalance: formData.get("startingBalance") });
    if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Enter a valid starting balance.");

    try {
        await resetAccount(db, userId, parsed.data.startingBalance);
        // The layout too: its header shows the paper balance.
        revalidatePath("/dashboard", "layout");
        return { status: "success", message: `Paper account reset to ${formatUsd(parsed.data.startingBalance)}.` };
    } catch {
        return failure("Could not reset your paper account. Try again.");
    }
}
