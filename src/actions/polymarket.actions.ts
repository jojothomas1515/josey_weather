"use server";

import { UserInputError } from "@polymarket/client";
import { eq } from "drizzle-orm";
import { accountUpdates } from "@/lib/account-updates";
import db from "@/lib/drizzle";
import { getCurrentSession } from "@/lib/get-current-session";
import { polymarketCredentials } from "@/db/schema/polymarket";
import { PolyMarketSecure, toPolymarketApiCredentials } from "@/services/polymarket-secure";
import publicClient from "@/services/polymarket";
import {
    CredentialsEncryptionConfigurationError,
    encryptPolymarketCredential,
} from "@/lib/polymarket-credentials-crypto";
import {
    CancelPolymarketOrderSchema,
    ExitLivePositionSchema,
    PlacePolymarketOrderSchema,
    SavePolymarketCredentialsSchema,
    type LimitOrderExpiry,
} from "@/validators/polymarket.validator";
import { checkPriceCents, quoteLimitOrder } from "@/lib/limit-order";
import { sellLivePosition } from "@/lib/live-exit";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { revalidatePath } from "next/cache";

export type PolymarketCredentialsActionState = {
    status: "idle" | "confirmation-required" | "success" | "error";
    message: string;
};

function confirmationRequired(): PolymarketCredentialsActionState {
    return {
        status: "confirmation-required",
        message: "Polymarket credentials already exist for your account. Confirm to replace them.",
    };
}

export async function savePolymarketCredentials(
    _previousState: PolymarketCredentialsActionState,
    formData: FormData,
): Promise<PolymarketCredentialsActionState> {
    try {
        const session = await getCurrentSession();
        const userId = session?.user.id;
        if (!userId) {
            return { status: "error", message: "Sign in again to connect Polymarket." };
        }

        const parsed = SavePolymarketCredentialsSchema.safeParse({
            mode: formData.get("mode"),
            privateKey: formData.get("privateKey"),
            apiKey: formData.get("apiKey"),
            secret: formData.get("secret"),
            passphrase: formData.get("passphrase"),
        });
        if (!parsed.success) {
            return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the credential fields." };
        }

        const existing = await db
            .select({ userId: polymarketCredentials.userId })
            .from(polymarketCredentials)
            .where(eq(polymarketCredentials.userId, userId))
            .limit(1);
        const confirmedUpdate = formData.get("confirmUpdate") === "yes";
        if (existing.length && !confirmedUpdate) return confirmationRequired();

        const parsedPrivateKey = parsed.data.privateKey;
        const apiCredentials = parsed.data.mode === "derive"
            ? await new PolyMarketSecure().deriveOrCreateApiCredentials(parsedPrivateKey)
            : toPolymarketApiCredentials({
                key: parsed.data.apiKey,
                secret: parsed.data.secret,
                passphrase: parsed.data.passphrase,
            });
        const secureClient = new PolyMarketSecure({ credentials: apiCredentials });
        await secureClient.getCollateralBalance(parsedPrivateKey);
        const encryptedCredentials = {
            userId,
            apiKey: encryptPolymarketCredential(apiCredentials.key),
            secret: encryptPolymarketCredential(apiCredentials.secret),
            passphrase: encryptPolymarketCredential(apiCredentials.passphrase),
            privateKey: encryptPolymarketCredential(parsedPrivateKey),
        };

        if (existing.length) {
            await db.insert(polymarketCredentials)
                .values(encryptedCredentials)
                .onConflictDoUpdate({
                    target: polymarketCredentials.userId,
                    set: {
                        apiKey: encryptedCredentials.apiKey,
                        secret: encryptedCredentials.secret,
                        passphrase: encryptedCredentials.passphrase,
                        privateKey: encryptedCredentials.privateKey,
                    },
                });
        } else {
            const inserted = await db.insert(polymarketCredentials)
                .values(encryptedCredentials)
                .onConflictDoNothing({ target: polymarketCredentials.userId })
                .returning({ userId: polymarketCredentials.userId });

            if (!inserted.length) return confirmationRequired();
        }
        accountUpdates.restartStream(userId);

        revalidatePath("/dashboard", "layout");
        return {
            status: "success",
            message: "Polymarket credentials connected successfully.",
        };
    } catch (error) {
        if (error instanceof CredentialsEncryptionConfigurationError) {
            return { status: "error", message: "Polymarket credential encryption is not configured on the server." };
        }
        return { status: "error", message: "Could not connect Polymarket or save credentials. Check the private key and try again." };
    }
}

export type PolymarketOrderActionState = {
    status: "idle" | "success" | "setup-required" | "error";
    message: string;
};

const LIMIT_ORDER_LIFETIME_SECONDS: Record<Exclude<LimitOrderExpiry, "gtc">, number> = {
    "1h": 60 * 60,
    "24h": 24 * 60 * 60,
    "7d": 7 * 24 * 60 * 60,
};

type PolymarketOrderResponse = Awaited<ReturnType<PolyMarketSecure["placeLimitBuyOrder"]>>;

function describeLimitOrder(response: Extract<PolymarketOrderResponse, { ok: true }>, shares: number): string {
    if (response.status === "delayed") return "Limit order accepted. Polymarket is delaying matching on this market; check Trades for its status.";
    if (response.status !== "matched") return "Limit order placed. It is open on the Trades page until it fills.";

    const filled = Number(response.takingAmount);
    if (!Number.isFinite(filled) || filled <= 0) return "Limit order matched. Check Trades for any shares still open.";
    return filled + 0.005 < shares
        ? `${filled.toLocaleString("en", { maximumFractionDigits: 2 })} of ${shares} shares filled. The rest is open on the Trades page.`
        : "Limit order filled successfully.";
}

export async function placePolymarketOrder(
    _previousState: PolymarketOrderActionState,
    formData: FormData,
): Promise<PolymarketOrderActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again before placing an order." };

    const parsed = PlacePolymarketOrderSchema.safeParse({
        orderType: formData.get("orderType"),
        eventSlug: formData.get("eventSlug"),
        marketId: formData.get("marketId"),
        assetId: formData.get("assetId"),
        outcome: formData.get("outcome"),
        amountMode: formData.get("amountMode"),
        amount: formData.get("amount"),
        limitPriceCents: formData.get("limitPriceCents"),
        expiry: formData.get("expiry"),
    });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter a valid order amount." };
    }

    const account = await getPolymarketClientForUser(userId);
    if (account.status !== "ready") {
        return { status: "setup-required", message: "Add Polymarket API credentials and a wallet key in Settings to trade." };
    }

    let submittingLimitOrder = false;
    try {
        const market = await publicClient.client.fetchMarket({ id: parsed.data.marketId });

        const outcome = market.outcomes[parsed.data.outcome];
        if (!outcome?.tokenId || outcome.tokenId !== parsed.data.assetId) {
            return { status: "error", message: "The selected outcome is no longer available." };
        }

        if (parsed.data.orderType === "limit") {
            const { minimumTickSize, minimumOrderSize } = market.trading;
            const quote = quoteLimitOrder({
                limitPriceCents: parsed.data.limitPriceCents,
                amountMode: parsed.data.amountMode,
                amount: parsed.data.amount,
                tickSize: minimumTickSize ?? null,
                minimumOrderSize: minimumOrderSize == null ? null : Number(minimumOrderSize),
            });
            if (!quote.ok) return { status: "error", message: quote.message };

            // Connect first so a sign-in failure is not mistaken for an uncertain submission.
            await account.client.connect(account.privateKey);
            const { expiry } = parsed.data;
            submittingLimitOrder = true;
            const response = await account.client.placeLimitBuyOrder(account.privateKey, {
                assetId: outcome.tokenId,
                price: quote.price,
                shares: quote.shares,
                expiration: expiry === "gtc"
                    ? undefined
                    : Math.floor(Date.now() / 1000) + LIMIT_ORDER_LIFETIME_SECONDS[expiry],
            });
            if (!response.ok) return { status: "error", message: response.message || "Polymarket rejected the order." };

            revalidatePath("/dashboard", "layout");
            return { status: "success", message: describeLimitOrder(response, quote.shares) };
        }

        const buyPrice = Number(await account.client.getBuyPrice(account.privateKey, outcome.tokenId));
        if (!Number.isFinite(buyPrice) || buyPrice <= 0) {
            return { status: "error", message: "A current buy quote is unavailable for this outcome." };
        }

        const notional = parsed.data.amountMode === "shares"
            ? parsed.data.amount * buyPrice
            : parsed.data.amount;
        const response = notional < 1
            ? await account.client.placeMarketableLimitOrder(account.privateKey, outcome.tokenId, notional, buyPrice)
            : await account.client.placeMarketOrder(account.privateKey, outcome.tokenId, notional);

        if (!response.ok) return { status: "error", message: response.message || "Polymarket rejected the order." };

        revalidatePath("/dashboard", "layout");
        return {
            status: "success",
            message: response.status === "matched" ? "Order filled successfully." : "Order status: " + response.status + ".",
        };
    } catch (error) {
        if (submittingLimitOrder && !(error instanceof UserInputError)) {
            return { status: "error", message: "Polymarket did not confirm this order, so it may have been placed. Check Active orders on the Trades page before trying again." };
        }
        return { status: "error", message: "Could not place this order. The market may have changed or the balance may be insufficient." };
    }
}

export type ExitLivePositionActionState = {
    /** "uncertain" means the shares may have been sold, so trying again is not safe yet. */
    status: "idle" | "success" | "error" | "uncertain";
    message: string;
};

export async function exitLivePosition(
    _previousState: ExitLivePositionActionState,
    formData: FormData,
): Promise<ExitLivePositionActionState> {
    const userId = (await getCurrentSession())?.user.id;
    if (!userId) return { status: "error", message: "Sign in again before exiting a position." };

    const parsed = ExitLivePositionSchema.safeParse({
        assetId: formData.get("assetId"),
        minPriceCents: formData.get("minPriceCents"),
    });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter a valid minimum price." };
    }

    let account: Awaited<ReturnType<typeof getPolymarketClientForUser>>;
    let book: Awaited<ReturnType<typeof publicClient.getOrderBook>>;
    try {
        [account, book] = await Promise.all([
            getPolymarketClientForUser(userId),
            publicClient.getOrderBook(parsed.data.assetId),
        ]);
    } catch {
        return { status: "error", message: "Could not read this market, so nothing was sold. Try again." };
    }
    if (account.status !== "ready") {
        return { status: "error", message: "Connect Polymarket with a signing key in Settings first." };
    }
    const minimum = checkPriceCents(parsed.data.minPriceCents, Number(book.tickSize), "minimum price");
    if (!minimum.ok) return { status: "error", message: minimum.message };

    const result = await sellLivePosition(account, {
        userId,
        assetId: parsed.data.assetId,
        conditionId: book.conditionId,
        minPrice: minimum.price,
    });
    revalidatePath("/dashboard", "layout");
    return result;
}

export async function cancelPolymarketOrder(
    _previousState: PolymarketOrderActionState,
    formData: FormData,
): Promise<PolymarketOrderActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again before cancelling an order." };

    const parsed = CancelPolymarketOrderSchema.safeParse({ orderId: formData.get("orderId") });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Choose an order to cancel." };
    }

    try {
        const account = await getPolymarketClientForUser(userId);
        if (account.status !== "ready") {
            return { status: "setup-required", message: "Connect Polymarket with a signing key in Settings first." };
        }

        const cancelled = await account.client.cancelOrder(account.privateKey, parsed.data.orderId);
        revalidatePath("/dashboard", "layout");
        return cancelled
            ? { status: "success", message: "Order cancelled." }
            : { status: "error", message: "This order could not be cancelled. It may have already filled or closed." };
    } catch {
        return { status: "error", message: "Polymarket did not confirm the cancellation. Check whether the order is still open before trying again." };
    }
}
