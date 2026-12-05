import "server-only";

import { and, eq, isNull, or, sql } from "drizzle-orm";
import db from "@/lib/drizzle";
import { botRuntime } from "@/db/schema/bot-runtime";
import { isBotType, type BotType } from "@/bot/registry";

const BOT_LEASE_SECONDS = 60;

export type BotRuntimeStatus = {
    desiredState: "running" | "stopped";
    workerActive: boolean;
    lastError: string | null;
};

export async function getBotRuntimeStatus(userId: string, botType: string): Promise<BotRuntimeStatus> {
    if (!userId.trim()) throw new Error("A user ID is required.");
    if (!isBotType(botType)) throw new Error(`Unknown bot type: ${botType}`);

    const [row] = await db.select({
        desiredState: botRuntime.desiredState,
        workerActive: sql<boolean>`coalesce(${botRuntime.leaseExpiresAt} > now(), false)`,
        lastError: botRuntime.lastError,
    }).from(botRuntime).where(and(
        eq(botRuntime.userId, userId),
        eq(botRuntime.botType, botType),
    )).limit(1);

    return {
        desiredState: row?.desiredState ?? "stopped",
        workerActive: Boolean(row?.workerActive),
        lastError: row?.lastError ?? null,
    };
}

export async function requestBotStart(userId: string, botType: string): Promise<void> {
    if (!userId.trim()) throw new Error("A user ID is required.");
    if (!isBotType(botType)) throw new Error(`Unknown bot type: ${botType}`);

    await db.insert(botRuntime)
        .values({ userId, botType, desiredState: "running", lastError: null })
        .onConflictDoUpdate({
            target: [botRuntime.userId, botRuntime.botType],
            set: { desiredState: "running", lastError: null },
        });
}

export async function requestBotStop(userId: string, botType: string): Promise<void> {
    if (!userId.trim()) throw new Error("A user ID is required.");
    if (!isBotType(botType)) throw new Error(`Unknown bot type: ${botType}`);

    await db.insert(botRuntime)
        .values({ userId, botType, desiredState: "stopped" })
        .onConflictDoUpdate({
            target: [botRuntime.userId, botRuntime.botType],
            set: { desiredState: "stopped" },
        });
}

export async function listRequestedBots() {
    const rows = await db.select().from(botRuntime)
        .where(eq(botRuntime.desiredState, "running"));
    return rows.filter((row) => isBotType(row.botType));
}

export async function claimBotLease(userId: string, botType: BotType, workerId: string): Promise<boolean> {
    const [claimed] = await db.update(botRuntime)
        .set({
            leaseOwner: workerId,
            leaseExpiresAt: sql`now() + (${BOT_LEASE_SECONDS} * interval '1 second')`,
            heartbeatAt: sql`now()`,
            lastError: null,
        })
        .where(and(
            eq(botRuntime.userId, userId),
            eq(botRuntime.botType, botType),
            eq(botRuntime.desiredState, "running"),
            or(
                isNull(botRuntime.leaseOwner),
                eq(botRuntime.leaseOwner, workerId),
                sql`${botRuntime.leaseExpiresAt} <= now()`,
            ),
        ))
        .returning({ userId: botRuntime.userId });
    return Boolean(claimed);
}

export async function renewBotLease(userId: string, botType: BotType, workerId: string): Promise<boolean> {
    const [renewed] = await db.update(botRuntime)
        .set({
            leaseExpiresAt: sql`now() + (${BOT_LEASE_SECONDS} * interval '1 second')`,
            heartbeatAt: sql`now()`,
        })
        .where(and(
            eq(botRuntime.userId, userId),
            eq(botRuntime.botType, botType),
            eq(botRuntime.leaseOwner, workerId),
            eq(botRuntime.desiredState, "running"),
            sql`${botRuntime.leaseExpiresAt} > now()`,
        ))
        .returning({ userId: botRuntime.userId });
    return Boolean(renewed);
}

export async function releaseBotLease(userId: string, botType: BotType, workerId: string): Promise<void> {
    await db.update(botRuntime)
        .set({ leaseOwner: null, leaseExpiresAt: null })
        .where(and(
            eq(botRuntime.userId, userId),
            eq(botRuntime.botType, botType),
            eq(botRuntime.leaseOwner, workerId),
        ));
}

export async function recordBotStartupError(userId: string, botType: BotType, workerId: string): Promise<void> {
    await db.update(botRuntime)
        .set({ lastError: "Bot startup failed." })
        .where(and(
            eq(botRuntime.userId, userId),
            eq(botRuntime.botType, botType),
            eq(botRuntime.leaseOwner, workerId),
        ));
}
