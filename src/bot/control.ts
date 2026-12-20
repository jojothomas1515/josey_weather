import "server-only";

import { and, eq, isNull, or, sql } from "drizzle-orm";
import db from "@/lib/drizzle";
import { botRuntime } from "@/db/schema/bot-runtime";
import type { BotMode } from "@/bot/executors/types";
import { botRegistry, isBotType, supportsMode, type BotType } from "@/bot/registry";

const BOT_LEASE_SECONDS = 60;

export type BotRuntimeStatus = {
    desiredState: "running" | "stopped";
    mode: BotMode;
    workerActive: boolean;
    lastError: string | null;
};

export type UserBot = {
    botType: string;
    name: string;
    description: string;
    status: BotRuntimeStatus;
};

/** Lists every registered bot with this user's status. A bot never requested before counts as stopped. */
export async function listBotsForUser(userId: string): Promise<UserBot[]> {
    if (!userId.trim()) throw new Error("A user ID is required.");

    const rows = await db.select({
        botType: botRuntime.botType,
        desiredState: botRuntime.desiredState,
        mode: botRuntime.mode,
        workerActive: sql<boolean>`coalesce(${botRuntime.leaseExpiresAt} > now(), false)`,
        lastError: botRuntime.lastError,
    }).from(botRuntime).where(eq(botRuntime.userId, userId));
    const rowsByType = new Map(rows.map((row) => [row.botType, row]));

    return Object.entries(botRegistry).map(([botType, { name, description }]) => {
        const row = rowsByType.get(botType);
        return {
            botType,
            name,
            description,
            status: {
                desiredState: row?.desiredState ?? "stopped",
                mode: row?.mode ?? "paper",
                workerActive: Boolean(row?.workerActive),
                lastError: row?.lastError ?? null,
            },
        };
    });
}

/** Creates the stopped, paper-mode row a bot has before anyone changes it. */
async function ensureBotRow(userId: string, botType: string, mode: BotMode): Promise<void> {
    if (!userId.trim()) throw new Error("A user ID is required.");
    if (!isBotType(botType)) throw new Error(`Unknown bot type: ${botType}`);
    if (!supportsMode(botType, mode)) throw new Error("This bot does not support that mode.");

    await db.insert(botRuntime)
        .values({ userId, botType })
        .onConflictDoNothing({ target: [botRuntime.userId, botRuntime.botType] });
}

/** Requests a start in the mode the caller saw. Returns false if the saved mode is now different. */
export async function requestBotStart(userId: string, botType: string, expectedMode: BotMode): Promise<boolean> {
    await ensureBotRow(userId, botType, expectedMode);
    const started = await db.update(botRuntime)
        .set({ desiredState: "running", lastError: null })
        .where(and(
            eq(botRuntime.userId, userId),
            eq(botRuntime.botType, botType),
            eq(botRuntime.mode, expectedMode),
        ))
        .returning({ userId: botRuntime.userId });
    return started.length > 0;
}

/** Switches a bot's mode. Returns false while it is requested to run or a worker still holds its lease. */
export async function setBotMode(userId: string, botType: string, mode: BotMode): Promise<boolean> {
    await ensureBotRow(userId, botType, mode);
    const changed = await db.update(botRuntime)
        .set({ mode, lastError: null })
        .where(and(
            eq(botRuntime.userId, userId),
            eq(botRuntime.botType, botType),
            eq(botRuntime.desiredState, "stopped"),
            or(isNull(botRuntime.leaseOwner), sql`${botRuntime.leaseExpiresAt} <= now()`),
        ))
        .returning({ userId: botRuntime.userId });
    return changed.length > 0;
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

/** Claims the lease and returns the mode saved at that moment, or null if it could not be claimed. */
export async function claimBotLease(userId: string, botType: BotType, workerId: string): Promise<BotMode | null> {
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
        .returning({ mode: botRuntime.mode });
    return claimed?.mode ?? null;
}

export async function renewBotLease(userId: string, botType: BotType, workerId: string, mode: BotMode): Promise<boolean> {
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
            eq(botRuntime.mode, mode),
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
