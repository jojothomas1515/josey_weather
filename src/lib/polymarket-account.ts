import "server-only";

import { eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { polymarketCredentials } from "@/db/schema/polymarket";
import {
    decryptPolymarketCredential,
    CredentialsEncryptionConfigurationError,
} from "@/lib/polymarket-credentials-crypto";
import {
    PolyMarketSecure,
    toPolymarketApiCredentials,
    type PolymarketFilledBuyOrder,
    type PolymarketOpenOrder,
} from "@/services/polymarket-secure";

export type PolymarketAccountStatus = {
    hasApiCredentials: boolean;
    hasSignerKey: boolean;
};

export type SavedPolymarketApiCredentials = {
    apiKey: string;
    secret: string;
    passphrase: string;
};

export async function getSavedPolymarketApiCredentials(userId: string): Promise<SavedPolymarketApiCredentials | null> {
    const [row] = await db.select({
        apiKey: polymarketCredentials.apiKey,
        secret: polymarketCredentials.secret,
        passphrase: polymarketCredentials.passphrase,
    }).from(polymarketCredentials).where(eq(polymarketCredentials.userId, userId)).limit(1);
    if (!row) return null;

    return {
        apiKey: decryptPolymarketCredential(row.apiKey),
        secret: decryptPolymarketCredential(row.secret),
        passphrase: decryptPolymarketCredential(row.passphrase),
    };
}

export async function getPolymarketAccountStatus(userId: string): Promise<PolymarketAccountStatus> {
    const [row] = await db.select({
        apiKey: polymarketCredentials.apiKey,
        privateKey: polymarketCredentials.privateKey,
    }).from(polymarketCredentials).where(eq(polymarketCredentials.userId, userId)).limit(1);

    return {
        hasApiCredentials: Boolean(row),
        hasSignerKey: Boolean(row?.privateKey),
    };
}

async function getPolymarketAccount(userId: string) {
    const [row] = await db.select().from(polymarketCredentials)
        .where(eq(polymarketCredentials.userId, userId))
        .limit(1);
    if (!row) return null;

    if (!row.privateKey) return { needsSigner: true as const };

    try {
        return {
            needsSigner: false as const,
            privateKey: decryptPolymarketCredential(row.privateKey),
            credentials: toPolymarketApiCredentials({
                key: decryptPolymarketCredential(row.apiKey),
                secret: decryptPolymarketCredential(row.secret),
                passphrase: decryptPolymarketCredential(row.passphrase),
            }),
        };
    } catch (error) {
        if (error instanceof CredentialsEncryptionConfigurationError) throw error;
        throw new Error("Saved Polymarket credentials could not be decrypted.");
    }
}

export async function getPolymarketBalanceForUser(userId: string) {
    const account = await getPolymarketAccount(userId);
    if (!account) return { status: "not-configured" as const, balance: null };
    if (account.needsSigner) return { status: "signer-required" as const, balance: null };

    try {
        const secureClient = new PolyMarketSecure({ credentials: account.credentials });
        const balance = await secureClient.getCollateralBalance(account.privateKey);
        return { status: "ready" as const, balance };
    } catch {
        return { status: "unavailable" as const, balance: null };
    }
}

export async function getPolymarketClientForUser(userId: string) {
    const account = await getPolymarketAccount(userId);
    if (!account) return { status: "not-configured" as const };
    if (account.needsSigner) return { status: "signer-required" as const };

    return {
        status: "ready" as const,
        privateKey: account.privateKey,
        client: new PolyMarketSecure({ credentials: account.credentials }),
    };
}

export type ActivePolymarketOrdersResult =
    | { status: "not-configured" | "signer-required" | "unavailable"; orders: [] }
    | { status: "ready"; orders: PolymarketOpenOrder[]; limitReached: boolean };

export async function getActivePolymarketOrdersForUser(userId: string): Promise<ActivePolymarketOrdersResult> {
    const account = await getPolymarketAccount(userId);
    if (!account) return { status: "not-configured", orders: [] };
    if (account.needsSigner) return { status: "signer-required", orders: [] };

    try {
        const secureClient = new PolyMarketSecure({ credentials: account.credentials });
        const result = await secureClient.listOpenOrders(account.privateKey);
        return { status: "ready", ...result };
    } catch {
        return { status: "unavailable", orders: [] };
    }
}

export async function getRecentFilledBuyOrdersForUser(userId: string): Promise<PolymarketFilledBuyOrder[]> {
    const account = await getPolymarketAccount(userId);
    if (!account || account.needsSigner) return [];

    try {
        const secureClient = new PolyMarketSecure({ credentials: account.credentials });
        return await secureClient.listRecentFilledBuyOrders(account.privateKey);
    } catch {
        return [];
    }
}
