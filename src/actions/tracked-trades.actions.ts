"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import db from "@/lib/drizzle";
import { getCurrentSession } from "@/lib/get-current-session";
import { trackedTrades } from "@/db/schema/tracked-trades";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { stopTrackingTrade } from "@/lib/tracked-trades";
import { StopTrackingTradeSchema, TrackPolymarketTradeSchema } from "@/validators/tracked-trade.validator";

export type TrackPolymarketTradeActionState = {
    status: "idle" | "success" | "error" | "setup-required";
    message: string;
};

export async function stopTrackingPolymarketTrade(
    _previousState: TrackPolymarketTradeActionState,
    formData: FormData,
): Promise<TrackPolymarketTradeActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return { status: "error", message: "Sign in again to stop tracking this trade." };

    const parsed = StopTrackingTradeSchema.safeParse({ tradeId: formData.get("tradeId") });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Choose a tracked trade to stop." };
    }

    try {
        const stopped = await stopTrackingTrade(userId, parsed.data.tradeId);
        revalidatePath("/dashboard/trades");
        return stopped
            ? { status: "success", message: "Stopped tracking. You still hold the shares." }
            : { status: "error", message: "This trade is already being sold or is no longer tracked." };
    } catch {
        return { status: "error", message: "Could not stop tracking this trade. Try again." };
    }
}

export async function trackPolymarketTrade(
    _previousState: TrackPolymarketTradeActionState,
    formData: FormData,
): Promise<TrackPolymarketTradeActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again to track this trade." };

    const parsed = TrackPolymarketTradeSchema.safeParse({
        orderId: formData.get("orderId"),
        exitProfitMode: formData.get("exitProfitMode"),
        targetProfitPercent: formData.get("targetProfitPercent"),
        targetProfitPricePerShare: formData.get("targetProfitPricePerShare"),
    });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the take-profit settings." };
    }

    const account = await getPolymarketClientForUser(userId);
    if (account.status !== "ready") {
        return { status: "setup-required", message: "Connect Polymarket with a signing key in Settings first." };
    }

    try {
        if (await account.client.isOrderOpen(account.privateKey, parsed.data.orderId)) {
            return { status: "error", message: "This buy order is still open. Cancel or finish it before tracking its filled shares." };
        }
        const order = await account.client.getFilledBuyOrder(account.privateKey, parsed.data.orderId);
        if (!order) return { status: "error", message: "No filled buy trade for this order was found on your Polymarket account." };
        const entryPrice = Number(order.averagePrice);
        if (!Number.isFinite(entryPrice) || entryPrice <= 0 || entryPrice > 1) {
            return { status: "error", message: "Polymarket returned an invalid average fill price for this order." };
        }

        const targetPrice = parsed.data.exitProfitMode === "percentage"
            ? entryPrice * (1 + parsed.data.targetProfitPercent / 100)
            : parsed.data.targetProfitPricePerShare;
        if (targetPrice > 1) {
            return { status: "error", message: "This take-profit target is above the maximum outcome price of $1." };
        }

        const existing = await db.select({ id: trackedTrades.id }).from(trackedTrades)
            .where(and(
                eq(trackedTrades.userId, userId),
                eq(trackedTrades.orderId, order.orderId),
            ))
            .limit(1);
        if (existing.length) return { status: "error", message: "This order is already tracked." };

        const [inserted] = await db.insert(trackedTrades).values({
            userId,
            orderId: order.orderId,
            conditionId: order.conditionId,
            assetId: order.assetId,
            entryPricePerShare: order.averagePrice,
            entryShares: order.filledShares,
            exitProfitMode: parsed.data.exitProfitMode,
            targetProfitPercent: parsed.data.exitProfitMode === "percentage"
                ? String(parsed.data.targetProfitPercent)
                : null,
            targetProfitPricePerShare: parsed.data.exitProfitMode === "price_per_share"
                ? String(parsed.data.targetProfitPricePerShare)
                : null,
        }).onConflictDoNothing({
            target: [trackedTrades.userId, trackedTrades.orderId],
        }).returning({ id: trackedTrades.id });

        if (!inserted) return { status: "error", message: "This order is already tracked." };

        revalidatePath("/dashboard/trades");
        return { status: "success", message: "Trade details and take-profit target saved." };
    } catch {
        return { status: "error", message: "Could not fetch this order from your Polymarket account." };
    }
}
