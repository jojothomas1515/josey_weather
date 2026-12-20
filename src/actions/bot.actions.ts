"use server";

import { revalidatePath } from "next/cache";
import { requestBotStart, requestBotStop, setBotMode as saveBotMode } from "@/bot/control";
import { isBotType, supportsMode } from "@/bot/registry";
import { getCurrentSession } from "@/lib/get-current-session";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { SetBotDesiredStateSchema, SetBotModeSchema } from "@/validators/bot.validator";

export type BotActionState = {
    status: "idle" | "success" | "error" | "setup-required";
    message: string;
};

export async function setBotDesiredState(
    _previousState: BotActionState,
    formData: FormData,
): Promise<BotActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again to manage the bot." };

    const parsed = SetBotDesiredStateSchema.safeParse({
        botType: formData.get("botType"),
        desiredState: formData.get("desiredState"),
        mode: formData.get("mode"),
    });
    if (!parsed.success) return { status: "error", message: "Choose a bot to start or stop." };
    const { botType, desiredState, mode } = parsed.data;
    if (!isBotType(botType)) return { status: "error", message: "This bot is no longer available." };

    try {
        if (desiredState === "running") {
            if (mode === "live") {
                const account = await getPolymarketClientForUser(userId);
                if (account.status !== "ready") {
                    return { status: "setup-required", message: "Connect Polymarket and add a signing key before starting the bot live." };
                }
            }
            const started = await requestBotStart(userId, botType, mode);
            revalidatePath("/dashboard/trades");
            if (!started) {
                return { status: "error", message: "This bot's mode was changed somewhere else, so it was not started. Check the mode and try again." };
            }
            return { status: "success", message: "Bot start requested. It will start when the worker picks up the request." };
        }

        await requestBotStop(userId, botType);
        revalidatePath("/dashboard/trades");
        return { status: "success", message: "Bot stop requested. The worker will stop it on its next check." };
    } catch {
        return { status: "error", message: "Could not update the bot request. Try again." };
    }
}

export async function setBotMode(
    _previousState: BotActionState,
    formData: FormData,
): Promise<BotActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again to manage the bot." };

    const parsed = SetBotModeSchema.safeParse({ botType: formData.get("botType"), mode: formData.get("mode") });
    if (!parsed.success) return { status: "error", message: "Choose Paper or Live." };
    const { botType, mode } = parsed.data;
    if (!isBotType(botType) || !supportsMode(botType, mode)) {
        return { status: "error", message: "This bot is not available in that mode." };
    }

    try {
        const changed = await saveBotMode(userId, botType, mode);
        revalidatePath("/dashboard/trades");
        return changed
            ? { status: "success", message: mode === "live" ? "This bot will trade live when you start it." : "This bot will trade on paper when you start it." }
            : { status: "error", message: "Stop the bot and wait for it to shut down before changing its mode." };
    } catch {
        return { status: "error", message: "Could not change the bot's mode. Try again." };
    }
}
