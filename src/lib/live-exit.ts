import "server-only";

import { InsufficientLiquidityError, SigningError, UserInputError } from "@polymarket/client";
import { and, eq, gt, inArray, notInArray, sql } from "drizzle-orm";
import { withUserOrderLock } from "@/bot/order-lock";
import { trackedTrades } from "@/db/schema/tracked-trades";
import db from "@/lib/drizzle";
import { sellableShares } from "@/lib/exit-price";
import type { PolyMarketSecure } from "@/services/polymarket-secure";

const LOCK_WAIT_MS = 15_000;
/** A sale the bot started longer ago than this has finished or was abandoned. */
const RECENT_SALE_MS = 2 * 60_000;

export type LiveExitAccount = {
    privateKey: string;
    client: Pick<PolyMarketSecure, "connect" | "getCurrentPositionSize" | "placeMarketSellOrder">;
};

export type LiveExitResult = { status: "success" | "error" | "uncertain"; message: string };

const notSold = (message: string): LiveExitResult => ({ status: "error", message });

const UNCERTAIN: LiveExitResult = {
    status: "uncertain",
    message: "Polymarket did not confirm this sale, so your shares may have been sold. Check your positions on Polymarket before trying again.",
};

/** These are thrown while the order is being prepared, so it was never sent. */
function wasNeverSent(error: unknown): boolean {
    return error instanceof UserInputError || error instanceof InsufficientLiquidityError || error instanceof SigningError;
}

/**
 * Sells every share of one outcome with a fill-or-kill order at `minPrice` or better, and ends its targets.
 * It holds the same order lock as the bot and claims the targets first, so the two can never both sell.
 * `minPrice` must be on the market's price step.
 */
export async function sellLivePosition(account: LiveExitAccount, input: {
    userId: string;
    assetId: string;
    conditionId: string;
    minPrice: number;
}, lockWaitMs = LOCK_WAIT_MS): Promise<LiveExitResult> {
    const { userId, assetId } = input;
    const onThisOutcome = and(eq(trackedTrades.userId, userId), eq(trackedTrades.assetId, assetId));
    const waiting = new AbortController();
    const waitLimit = setTimeout(() => waiting.abort(), lockWaitMs);
    let claimed: string[] = [];
    let submitted = false;

    const release = async () => {
        if (!claimed.length) return;
        await db.update(trackedTrades).set({ status: "tracking" })
            .where(and(inArray(trackedTrades.id, claimed), eq(trackedTrades.status, "closing")));
    };

    try {
        // Sign in first, so a failure here is never mistaken for an unconfirmed sale.
        await account.client.connect(account.privateKey);

        return await withUserOrderLock(userId, waiting.signal, async (lockSignal) => {
            clearTimeout(waitLimit);

            const claims = await db.update(trackedTrades).set({ status: "closing" })
                .where(and(onThisOutcome, eq(trackedTrades.status, "tracking")))
                .returning({ id: trackedTrades.id });
            claimed = claims.map((trade) => trade.id);

            // Checked after claiming, so the bot cannot start a sale in between.
            const [botSale] = await db.select({ id: trackedTrades.id }).from(trackedTrades).where(and(
                onThisOutcome,
                eq(trackedTrades.status, "closing"),
                gt(trackedTrades.updatedAt, new Date(Date.now() - RECENT_SALE_MS)),
                claimed.length ? notInArray(trackedTrades.id, claimed) : undefined,
            )).limit(1);
            if (botSale) {
                await release();
                return notSold("A sale of this position is already in progress. Wait two minutes, then check your positions.");
            }

            const shares = sellableShares(
                await account.client.getCurrentPositionSize(account.privateKey, assetId, input.conditionId),
            );
            if (shares <= 0) {
                await release();
                return notSold("Polymarket shows no shares left to sell in this position.");
            }
            if (lockSignal.aborted) throw new Error("Order lock was lost before submitting the sell.");

            submitted = true;
            const response = await account.client.placeMarketSellOrder(
                account.privateKey, assetId, shares, input.minPrice,
            );
            if (!response.ok) {
                submitted = false;
                await release();
                return notSold(response.code === "fok_not_filled"
                    ? "Nothing was sold: there were not enough buyers at your minimum price or better for all your shares."
                    : `Nothing was sold. Polymarket rejected the order: ${response.message || response.code}`);
            }
            if (response.status !== "matched") {
                // Accepted but queued, so it can still fill. Saving the ID lets the bot verify it when it next starts.
                if (claimed.length) {
                    await db.update(trackedTrades).set({ exitOrderId: response.orderId })
                        .where(inArray(trackedTrades.id, claimed));
                }
                return UNCERTAIN;
            }

            const sold = `Sold ${shares.toLocaleString("en", { maximumFractionDigits: 2 })} shares for $${Number(response.takingAmount).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} before any fee.`;
            try {
                // Older unfinished targets end too: none of these shares are left to sell.
                await db.update(trackedTrades).set({
                    status: "closed",
                    closedAt: new Date(),
                    exitOrderId: sql`coalesce(${trackedTrades.exitOrderId}, ${response.orderId})`,
                }).where(and(onThisOutcome, inArray(trackedTrades.status, ["tracking", "closing"])));
                return { status: "success", message: sold };
            } catch {
                return { status: "success", message: `${sold} Its take-profit targets could not be updated, but the bot will not sell them.` };
            }
        });
    } catch (error) {
        if (submitted && !wasNeverSent(error)) return UNCERTAIN;
        await release().catch(() => undefined);
        return notSold(waiting.signal.aborted
            ? "Another order is still being sent for your account, so nothing was sold. Try again in a moment."
            : "Could not send this order, so nothing was sold. Try again.");
    } finally {
        clearTimeout(waitLimit);
    }
}
