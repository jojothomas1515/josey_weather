import type { BotMode } from "@/bot/executors/types";

export type TradesTab = "open" | "history";

export function tradesUrl(mode: BotMode, tab: TradesTab = "open") {
    return `/dashboard/trades?view=${mode}${tab === "history" ? "&tab=history" : ""}`;
}
