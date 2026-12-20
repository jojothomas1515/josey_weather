import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type db from "@/lib/drizzle";
import { paperAccounts, paperOrders, paperPositions, paperTrackedTrades } from "@/db/schema/paper";
import {
    averagePrice,
    fillAtPrice,
    fromMicro,
    simulateSell,
    toMicro,
    type BookLevel,
    type FeeTerms,
    type SimulatedFill,
} from "@/lib/paper-fill";
import { buysToTrack } from "@/lib/position-buys";
import { takeProfitColumns, targetPriceForRule, type TakeProfitRule } from "@/lib/take-profit";

export const DEFAULT_PAPER_BALANCE = "1000";
const HISTORY_LIMIT = 50;

export type PaperDatabase = Pick<typeof db, "select" | "selectDistinct" | "insert" | "update" | "delete" | "transaction">;
type PaperTransaction = Parameters<Parameters<PaperDatabase["transaction"]>[0]>[0];
type PaperAccount = typeof paperAccounts.$inferSelect;
export type PaperOrder = typeof paperOrders.$inferSelect;
export type PaperPosition = typeof paperPositions.$inferSelect;
export type PaperTrackedTrade = typeof paperTrackedTrades.$inferSelect;

function micro(value: string): bigint {
    const units = toMicro(value);
    if (units === null) throw new Error("Invalid stored paper amount.");
    return units;
}

/** Runs one paper change while holding the user's account row, creating the account on first use. */
async function withLockedAccount<T>(
    database: PaperDatabase,
    userId: string,
    change: (tx: PaperTransaction, account: PaperAccount) => Promise<T>,
): Promise<T> {
    return database.transaction(async (tx) => {
        await tx.insert(paperAccounts)
            .values({ userId, startingBalance: DEFAULT_PAPER_BALANCE, cashBalance: DEFAULT_PAPER_BALANCE })
            .onConflictDoNothing({ target: paperAccounts.userId });
        const [account] = await tx.select().from(paperAccounts)
            .where(eq(paperAccounts.userId, userId))
            .for("update");
        if (!account) throw new Error("The paper account could not be opened.");
        return change(tx, account);
    });
}

async function setCash(tx: PaperTransaction, userId: string, cash: bigint) {
    await tx.update(paperAccounts).set({ cashBalance: fromMicro(cash) }).where(eq(paperAccounts.userId, userId));
}

async function getPosition(tx: PaperTransaction, userId: string, assetId: string): Promise<PaperPosition | undefined> {
    const [position] = await tx.select().from(paperPositions)
        .where(and(eq(paperPositions.userId, userId), eq(paperPositions.assetId, assetId)));
    return position;
}

/** Takes shares out of a position, credits the proceeds and records the order. */
async function closeShares(tx: PaperTransaction, account: PaperAccount, position: PaperPosition, input: {
    requestId: string;
    side: "sell" | "settlement";
    fill: SimulatedFill;
    fees: FeeTerms;
}): Promise<PaperOrder> {
    const { fill } = input;
    const heldShares = micro(position.shares);
    const heldCost = micro(position.cost);
    const soldAll = fill.shares === heldShares;
    const soldCost = soldAll ? heldCost : heldCost * fill.shares / heldShares;
    const proceeds = fill.value - fill.fee;

    const [order] = await tx.insert(paperOrders).values({
        userId: account.userId,
        requestId: input.requestId,
        side: input.side,
        conditionId: position.conditionId,
        assetId: position.assetId,
        outcome: position.outcome,
        shares: fromMicro(fill.shares),
        averagePrice: averagePrice(fill),
        value: fromMicro(fill.value),
        fee: fromMicro(fill.fee),
        feeRate: input.fees.rate,
        feeExponent: String(input.fees.exponent),
        realizedProfit: fromMicro(proceeds - soldCost),
    }).returning();

    const thisPosition = and(
        eq(paperPositions.userId, account.userId),
        eq(paperPositions.assetId, position.assetId),
    );
    if (soldAll) {
        await tx.delete(paperPositions).where(thisPosition);
    } else {
        await tx.update(paperPositions)
            .set({ shares: fromMicro(heldShares - fill.shares), cost: fromMicro(heldCost - soldCost) })
            .where(thisPosition);
    }
    await setCash(tx, account.userId, micro(account.cashBalance) + proceeds);
    return order;
}

export type PaperBuyResult =
    | { kind: "filled" | "duplicate"; order: PaperOrder }
    | { kind: "insufficient-cash"; cash: string; cost: string };

export async function recordPaperBuy(database: PaperDatabase, input: {
    userId: string;
    requestId: string;
    conditionId: string;
    assetId: string;
    outcome: string;
    fill: SimulatedFill;
    fees: FeeTerms;
}): Promise<PaperBuyResult> {
    const { userId, requestId, conditionId, assetId, outcome, fill, fees } = input;
    return withLockedAccount(database, userId, async (tx, account): Promise<PaperBuyResult> => {
        const [existing] = await tx.select().from(paperOrders)
            .where(and(eq(paperOrders.userId, userId), eq(paperOrders.requestId, requestId)));
        if (existing) return { kind: "duplicate", order: existing };

        const cost = fill.value + fill.fee;
        const cash = micro(account.cashBalance);
        if (cost > cash) return { kind: "insufficient-cash", cash: account.cashBalance, cost: fromMicro(cost) };

        const [order] = await tx.insert(paperOrders).values({
            userId,
            requestId,
            side: "buy",
            conditionId,
            assetId,
            outcome,
            shares: fromMicro(fill.shares),
            averagePrice: averagePrice(fill),
            value: fromMicro(fill.value),
            fee: fromMicro(fill.fee),
            feeRate: fees.rate,
            feeExponent: String(fees.exponent),
        }).returning();
        await tx.insert(paperPositions)
            .values({ userId, assetId, conditionId, outcome, shares: fromMicro(fill.shares), cost: fromMicro(cost) })
            .onConflictDoUpdate({
                target: [paperPositions.userId, paperPositions.assetId],
                set: {
                    shares: sql`${paperPositions.shares} + excluded.shares`,
                    cost: sql`${paperPositions.cost} + excluded.cost`,
                    updatedAt: new Date(),
                },
            });
        await setCash(tx, userId, cash - cost);
        return { kind: "filled", order };
    });
}

const isUsersBuy = (userId: string, orderId: string) => and(
    eq(paperOrders.id, orderId),
    eq(paperOrders.userId, userId),
    eq(paperOrders.side, "buy"),
);

export async function getPaperBuyOrder(database: PaperDatabase, userId: string, orderId: string): Promise<PaperOrder | null> {
    const [order] = await database.select().from(paperOrders).where(isUsersBuy(userId, orderId));
    return order ?? null;
}

export async function trackPaperOrder(
    database: PaperDatabase,
    userId: string,
    orderId: string,
    target: TakeProfitRule,
): Promise<"tracked" | "already-tracked" | "not-held"> {
    return withLockedAccount(database, userId, async (tx) => {
        const [order] = await tx.select().from(paperOrders).where(isUsersBuy(userId, orderId));
        if (!order || !(await getPosition(tx, userId, order.assetId))) return "not-held";

        return await insertTarget(tx, order, order.shares, target) ? "tracked" : "already-tracked";
    });
}

async function insertTarget(tx: PaperTransaction, order: PaperOrder, shares: string, target: TakeProfitRule): Promise<boolean> {
    const inserted = await tx.insert(paperTrackedTrades).values({
        userId: order.userId,
        entryOrderId: order.id,
        conditionId: order.conditionId,
        assetId: order.assetId,
        entryPricePerShare: order.averagePrice,
        entryShares: shares,
        ...takeProfitColumns(target),
    }).onConflictDoNothing({ target: paperTrackedTrades.entryOrderId }).returning({ id: paperTrackedTrades.id });
    return inserted.length > 0;
}

/** Sets a target on every buy in a position that has none yet. Returns how many, or why none were set. */
export async function trackPaperPosition(
    database: PaperDatabase,
    userId: string,
    assetId: string,
    target: TakeProfitRule,
): Promise<number | "not-held" | "above-maximum"> {
    return withLockedAccount(database, userId, async (tx) => {
        const position = await getPosition(tx, userId, assetId);
        if (!position) return "not-held";
        const buys = await tx.select({ order: paperOrders, status: paperTrackedTrades.status })
            .from(paperOrders)
            .leftJoin(paperTrackedTrades, eq(paperTrackedTrades.entryOrderId, paperOrders.id))
            .where(and(eq(paperOrders.userId, userId), eq(paperOrders.assetId, assetId), eq(paperOrders.side, "buy")))
            .orderBy(desc(paperOrders.createdAt));
        const picked = buysToTrack(Number(position.shares), buys.map(({ order, status }) => ({
            order, shares: order.shares, targetStatus: status ?? undefined,
        })));
        if (picked.some(({ buy }) => targetPriceForRule(Number(buy.order.averagePrice), target) === null)) return "above-maximum";
        for (const { buy, shares } of picked) await insertTarget(tx, buy.order, shares, target);
        return picked.length;
    });
}

/** Removes a target without selling. Returns false if it was already sold or removed. */
export async function stopTrackingPaperTrade(database: PaperDatabase, userId: string, tradeId: string): Promise<boolean> {
    // Takes the same account lock as a sale, so a target is either sold or removed, never both.
    return withLockedAccount(database, userId, async (tx) => {
        const removed = await tx.delete(paperTrackedTrades).where(and(
            eq(paperTrackedTrades.id, tradeId),
            eq(paperTrackedTrades.userId, userId),
            eq(paperTrackedTrades.status, "tracking"),
        )).returning({ id: paperTrackedTrades.id });
        return removed.length > 0;
    });
}

export async function listTrackingPaperTrades(database: PaperDatabase, userId: string): Promise<PaperTrackedTrade[]> {
    return database.select().from(paperTrackedTrades)
        .where(and(eq(paperTrackedTrades.userId, userId), eq(paperTrackedTrades.status, "tracking")));
}

const BOT_EXIT_PREFIX = "exit:";

/** Tells a sale the bot made apart from one made with the Exit button. */
export function isBotSale(order: Pick<PaperOrder, "side" | "requestId">): boolean {
    return order.side === "sell" && order.requestId.startsWith(BOT_EXIT_PREFIX);
}

async function markClosed(tx: PaperTransaction, tradeId: string, exitOrderId: string) {
    await tx.update(paperTrackedTrades)
        .set({ status: "closed", exitOrderId, closedAt: new Date() })
        .where(and(eq(paperTrackedTrades.id, tradeId), eq(paperTrackedTrades.status, "tracking")));
}

/** Sells a tracked trade at or above `minimumPrice`. The sell, cash and status change together or not at all. */
export async function closePaperTrade(database: PaperDatabase, input: {
    userId: string;
    tradeId: string;
    minimumPrice: number;
    bids: readonly BookLevel[];
    fees: FeeTerms;
}): Promise<"closed" | "not-filled" | "empty" | "gone"> {
    return withLockedAccount(database, input.userId, async (tx, account) => {
        const [trade] = await tx.select().from(paperTrackedTrades).where(and(
            eq(paperTrackedTrades.id, input.tradeId),
            eq(paperTrackedTrades.userId, input.userId),
            eq(paperTrackedTrades.status, "tracking"),
        ));
        if (!trade) return "gone";
        const position = await getPosition(tx, input.userId, trade.assetId);
        if (!position) return "empty";

        const entryShares = micro(trade.entryShares);
        const heldShares = micro(position.shares);
        const fill = simulateSell({
            bids: input.bids,
            shares: entryShares < heldShares ? entryShares : heldShares,
            minimumPrice: input.minimumPrice,
            fees: input.fees,
        });
        if (!fill) return "not-filled";

        const order = await closeShares(tx, account, position, {
            requestId: `${BOT_EXIT_PREFIX}${trade.id}`,
            side: "sell",
            fill,
            fees: input.fees,
        });
        await markClosed(tx, trade.id, order.id);
        return "closed";
    });
}

/** Ends every target still watching this outcome. */
async function closeTargets(tx: PaperTransaction, userId: string, assetId: string, exitOrderId: string) {
    const openTrades = await tx.select({ id: paperTrackedTrades.id }).from(paperTrackedTrades).where(and(
        eq(paperTrackedTrades.userId, userId),
        eq(paperTrackedTrades.assetId, assetId),
        eq(paperTrackedTrades.status, "tracking"),
    ));
    for (const trade of openTrades) await markClosed(tx, trade.id, exitOrderId);
}

/** Sells a whole position at `price` and ends its targets. Returns null if it is no longer held or cannot be priced. */
export async function exitPaperPosition(database: PaperDatabase, input: {
    userId: string;
    assetId: string;
    price: number;
    fees: FeeTerms;
}): Promise<PaperOrder | null> {
    return withLockedAccount(database, input.userId, async (tx, account) => {
        const position = await getPosition(tx, input.userId, input.assetId);
        const fill = position && fillAtPrice({ shares: micro(position.shares), price: input.price, fees: input.fees });
        if (!position || !fill) return null;
        const order = await closeShares(tx, account, position, {
            requestId: `manual:${randomUUID()}`,
            side: "sell",
            fill,
            fees: input.fees,
        });
        await closeTargets(tx, input.userId, input.assetId, order.id);
        return order;
    });
}

/** Pays out a user's positions in a resolved market. Repeating it changes nothing. */
export async function settlePaperPositions(
    database: PaperDatabase,
    userId: string,
    conditionId: string,
    payouts: ReadonlyMap<string, string>,
): Promise<number> {
    return withLockedAccount(database, userId, async (tx, lockedAccount) => {
        let account = lockedAccount;
        let settled = 0;
        const positions = await tx.select().from(paperPositions)
            .where(and(eq(paperPositions.userId, userId), eq(paperPositions.conditionId, conditionId)));

        for (const position of positions) {
            const payout = payouts.get(position.assetId);
            if (payout === undefined) continue;
            const shares = micro(position.shares);
            const value = shares * micro(payout) / BigInt(1_000_000);
            const order = await closeShares(tx, account, position, {
                requestId: `settlement:${position.assetId}`,
                side: "settlement",
                fill: { shares, value, fee: BigInt(0) },
                fees: { rate: "0", exponent: 1 },
            });
            await closeTargets(tx, userId, position.assetId, order.id);
            account = { ...account, cashBalance: fromMicro(micro(account.cashBalance) + value) };
            settled += 1;
        }
        return settled;
    });
}

export async function listOpenPaperMarkets(database: PaperDatabase): Promise<Array<{ userId: string; conditionId: string }>> {
    return database.selectDistinct({
        userId: paperPositions.userId,
        conditionId: paperPositions.conditionId,
    }).from(paperPositions);
}

/** Clears all paper activity and starts again with `startingBalance`. */
export async function resetPaperAccount(database: PaperDatabase, userId: string, startingBalance: string): Promise<void> {
    await withLockedAccount(database, userId, async (tx) => {
        await tx.delete(paperTrackedTrades).where(eq(paperTrackedTrades.userId, userId));
        await tx.delete(paperPositions).where(eq(paperPositions.userId, userId));
        await tx.delete(paperOrders).where(eq(paperOrders.userId, userId));
        await tx.update(paperAccounts)
            .set({ startingBalance, cashBalance: startingBalance })
            .where(eq(paperAccounts.userId, userId));
    });
}

/** Reads the cash balance without creating an account. */
export async function getPaperCash(database: PaperDatabase, userId: string): Promise<string> {
    const [account] = await database.select({ cash: paperAccounts.cashBalance })
        .from(paperAccounts).where(eq(paperAccounts.userId, userId));
    return account?.cash ?? DEFAULT_PAPER_BALANCE;
}

export async function getPaperOverview(database: PaperDatabase, userId: string) {
    const [accounts, positions, orders, trackedTrades, totals] = await Promise.all([
        database.select().from(paperAccounts).where(eq(paperAccounts.userId, userId)),
        database.select().from(paperPositions)
            .where(eq(paperPositions.userId, userId))
            .orderBy(desc(paperPositions.updatedAt)),
        database.select().from(paperOrders)
            .where(eq(paperOrders.userId, userId))
            .orderBy(desc(paperOrders.createdAt))
            .limit(HISTORY_LIMIT),
        database.select().from(paperTrackedTrades)
            .where(eq(paperTrackedTrades.userId, userId))
            .orderBy(desc(paperTrackedTrades.createdAt)),
        database.select({
            fees: sql<string>`coalesce(sum(${paperOrders.fee}), 0)`,
            realizedProfit: sql<string>`coalesce(sum(${paperOrders.realizedProfit}), 0)`,
        }).from(paperOrders).where(eq(paperOrders.userId, userId)),
    ]);
    return {
        cash: accounts[0]?.cashBalance ?? DEFAULT_PAPER_BALANCE,
        startingBalance: accounts[0]?.startingBalance ?? DEFAULT_PAPER_BALANCE,
        positions,
        orders,
        trackedTrades,
        feesPaid: totals[0]?.fees ?? "0",
        realizedProfit: totals[0]?.realizedProfit ?? "0",
    };
}
