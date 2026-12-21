import type { BotMode } from "@/bot/executors/types";
import { startTrackedTradeBot } from "@/bot/tracked-trade-bot";

export type BotHandle = { stop: () => Promise<void> };
export type BotHandler = {
    /** Shown to users on the Trades page. */
    name: string;
    description: string;
    modes: readonly BotMode[];
    start: (userId: string, mode: BotMode) => Promise<BotHandle>;
};

export const botRegistry = {
    "tracked-trades": {
        name: "Take-profit bot",
        description: "Sells your tracked trades when they reach their take-profit target.",
        modes: ["paper", "live"],
        start: startTrackedTradeBot,
    },
} satisfies Record<string, BotHandler>;

export type BotType = keyof typeof botRegistry;

export function supportsMode(botType: BotType, mode: BotMode): boolean {
    const handler: BotHandler = botRegistry[botType];
    return handler.modes.includes(mode);
}

export function isBotType(botType: string): botType is BotType {
    return Object.hasOwn(botRegistry, botType);
}
