import { startTrackedTradeBot } from "@/bot/tracked-trade-bot";

export type BotHandle = { stop: () => Promise<void> };
export type BotHandler = { start: (userId: string) => Promise<BotHandle> };

export const botRegistry = {
    "tracked-trades": { start: startTrackedTradeBot },
} satisfies Record<string, BotHandler>;

export type BotType = keyof typeof botRegistry;

export function isBotType(botType: string): botType is BotType {
    return Object.hasOwn(botRegistry, botType);
}
