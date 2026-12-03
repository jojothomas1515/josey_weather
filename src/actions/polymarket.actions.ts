"use server";

import { eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { getCurrentSession } from "@/lib/get-current-session";
import { polymarketCredentials } from "@/db/schema/polymarket";
import { PolyMarketSecure } from "@/services/polymarket-secure";
import {
    CredentialsEncryptionConfigurationError,
    encryptPolymarketCredential,
} from "@/lib/polymarket-credentials-crypto";
import { PolymarketPrivateKeySchema } from "@/validators/polymarket.validator";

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

        const parsedPrivateKey = PolymarketPrivateKeySchema.safeParse(formData.get("privateKey"));
        if (!parsedPrivateKey.success) {
            return { status: "error", message: parsedPrivateKey.error.issues[0]?.message ?? "Enter a valid private key." };
        }

        const existing = await db
            .select({ userId: polymarketCredentials.userId })
            .from(polymarketCredentials)
            .where(eq(polymarketCredentials.userId, userId))
            .limit(1);
        const confirmedUpdate = formData.get("confirmUpdate") === "yes";
        if (existing.length && !confirmedUpdate) return confirmationRequired();

        const apiCredentials = await new PolyMarketSecure().deriveOrCreateApiCredentials(parsedPrivateKey.data);
        const encryptedCredentials = {
            userId,
            apiKey: encryptPolymarketCredential(apiCredentials.key),
            secret: encryptPolymarketCredential(apiCredentials.secret),
            passphrase: encryptPolymarketCredential(apiCredentials.passphrase),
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
                    },
                });
        } else {
            const inserted = await db.insert(polymarketCredentials)
                .values(encryptedCredentials)
                .onConflictDoNothing({ target: polymarketCredentials.userId })
                .returning({ userId: polymarketCredentials.userId });

            if (!inserted.length) return confirmationRequired();
        }

        return { status: "success", message: "Polymarket credentials connected successfully." };
    } catch (error) {
        if (error instanceof CredentialsEncryptionConfigurationError) {
            return { status: "error", message: "Polymarket credential encryption is not configured on the server." };
        }
        return { status: "error", message: "Could not connect Polymarket or save credentials. Check the private key and try again." };
    }
}
