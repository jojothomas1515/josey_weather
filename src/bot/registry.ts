import { startTrackedTradeBot } from "@/bot/tracked-trade-bot";

export type BotHandle = { stop: () => Promise<void> };
export type BotHandler = {
    /** Shown to users on the Trades page. */
    name: string;
    description: string;
    start: (userId: string) => Promise<BotHandle>;
};

export const botRegistry = {
    "tracked-trades": {
        name: "Take-profit bot",
        description: "Sells your tracked trades when they reach their take-profit target.",
        start: startTrackedTradeBot,
    },
} satisfies Record<string, BotHandler>;

export type BotType = keyof typeof botRegistry;

export function isBotType(botType: string): botType is BotType {
    return Object.hasOwn(botRegistry, botType);
}
