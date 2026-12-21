'use client';

import { useSyncExternalStore } from "react";
import type { BotMode } from "@/bot/executors/types";

const STORAGE_KEY = "trading-mode";
const DEFAULT_MODE: BotMode = "paper";

const listeners = new Set<() => void>();
// Used only when the browser blocks localStorage, so the switch still works until the page is reloaded.
let unsavedMode: BotMode | null = null;

function readMode(): BotMode {
    if (unsavedMode) return unsavedMode;
    try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        return saved === "live" || saved === "paper" ? saved : DEFAULT_MODE;
    } catch {
        return DEFAULT_MODE;
    }
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    // Fires when another tab changes the mode.
    window.addEventListener("storage", listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
    };
}

/** Saves the one Paper/Live choice shared by the Trades page, the trade modal and bot starts. */
export function setTradingMode(mode: BotMode) {
    try {
        window.localStorage.setItem(STORAGE_KEY, mode);
        unsavedMode = null;
    } catch {
        unsavedMode = mode;
    }
    listeners.forEach((listener) => listener());
}

/** The saved Paper/Live choice, or null while the server's HTML is being hydrated. */
export function useTradingMode(): BotMode | null {
    return useSyncExternalStore(subscribe, readMode, () => null);
}
