"use server";

import { eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { getCurrentSession } from "@/lib/get-current-session";
import { polymarketCredentials } from "@/db/schema/polymarket";
import { PolyMarketSecure, toPolymarketApiCredentials } from "@/services/polymarket-secure";
import publicClient from "@/services/polymarket";
import {
    CredentialsEncryptionConfigurationError,
    encryptPolymarketCredential,
} from "@/lib/polymarket-credentials-crypto";
import { PlacePolymarketOrderSchema, SavePolymarketCredentialsSchema } from "@/validators/polymarket.validator";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { revalidatePath } from "next/cache";

export type PolymarketCredentialsActionState = {
    status: "idle" | "confirmation-required" | "success" | "error";
    message: string;
    savedCredentials?: { apiKey: string; secret: string; passphrase: string };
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

        revalidatePath("/dashboard", "layout");
        return {
            status: "success",
            message: "Polymarket credentials connected successfully.",
            savedCredentials: {
                apiKey: apiCredentials.key,
                secret: apiCredentials.secret,
                passphrase: apiCredentials.passphrase,
            },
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

export async function placePolymarketOrder(
    _previousState: PolymarketOrderActionState,
    formData: FormData,
): Promise<PolymarketOrderActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again before placing an order." };

    const parsed = PlacePolymarketOrderSchema.safeParse({
        eventSlug: formData.get("eventSlug"),
        marketId: formData.get("marketId"),
        assetId: formData.get("assetId"),
        outcome: formData.get("outcome"),
        amountMode: formData.get("amountMode"),
        amount: formData.get("amount"),
    });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter a valid order amount." };
    }

    const account = await getPolymarketClientForUser(userId);
    if (account.status !== "ready") {
        return { status: "setup-required", message: "Add Polymarket API credentials and a wallet key in Settings to trade." };
    }

    try {
        const market = await publicClient.client.fetchMarket({ id: parsed.data.marketId });



        const outcome = market.outcomes[parsed.data.outcome];
        console.log(outcome);
        if (!outcome?.tokenId || outcome.tokenId !== parsed.data.assetId) {
            return { status: "error", message: "The selected outcome is no longer available." };
        }

        const buyPrice = Number(await account.client.getBuyPrice(account.privateKey, outcome.tokenId));
        console.log("buyPrice", buyPrice);
        if (!Number.isFinite(buyPrice) || buyPrice <= 0) {
            return { status: "error", message: "A current buy quote is unavailable for this outcome." };
        }

        const notional = parsed.data.amountMode === "shares"
            ? parsed.data.amount * buyPrice
            : parsed.data.amount;
        const shares = parsed.data.amountMode === "shares"
            ? parsed.data.amount
            : notional / buyPrice;
        const response = shares > 5 && notional < 1
            ? await account.client.placeMarketableLimitOrder(account.privateKey, outcome.tokenId, notional, buyPrice)
            : await account.client.placeMarketOrder(account.privateKey, outcome.tokenId, notional);

        if (!response.ok) return { status: "error", message: response.message || "Polymarket rejected the order." };

        revalidatePath("/dashboard", "layout");
        return {
            status: "success",
            message: response.status === "matched" ? "Order filled successfully." : "Order status: " + response.status + ".",
        };
    } catch {
        return { status: "error", message: "Could not place this order. The market may have changed or the balance may be insufficient." };
    }
}
