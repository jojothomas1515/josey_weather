"use server";

import { revalidatePath } from "next/cache";
import { requestBotStart, requestBotStop } from "@/bot/control";
import { isBotType, supportsMode } from "@/bot/registry";
import { getCurrentSession } from "@/lib/get-current-session";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { SetBotDesiredStateSchema } from "@/validators/bot.validator";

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
            if (!supportsMode(botType, mode)) return { status: "error", message: "This bot is not available in that mode." };
            if (mode === "live") {
                const account = await getPolymarketClientForUser(userId);
                if (account.status !== "ready") {
                    return { status: "setup-required", message: "Connect Polymarket and add a signing key before starting the bot live." };
                }
            }
            const started = await requestBotStart(userId, botType, mode);
            revalidatePath("/dashboard/trades");
            if (!started) {
                return { status: "error", message: "This bot is still active in the other mode. Stop it and wait for it to shut down, then try again." };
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
