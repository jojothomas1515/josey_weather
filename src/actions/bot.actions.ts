"use server";

import { revalidatePath } from "next/cache";
import { requestBotStart, requestBotStop } from "@/bot/control";
import { getCurrentSession } from "@/lib/get-current-session";
import { getPolymarketClientForUser } from "@/lib/polymarket-account";
import { TrackedTradesBotDesiredStateSchema } from "@/validators/bot.validator";

export type TrackedTradesBotActionState = {
    status: "idle" | "success" | "error" | "setup-required";
    message: string;
};

export async function setTrackedTradesBotDesiredState(
    _previousState: TrackedTradesBotActionState,
    formData: FormData,
): Promise<TrackedTradesBotActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in again to manage the bot." };

    const parsed = TrackedTradesBotDesiredStateSchema.safeParse(formData.get("desiredState"));
    if (!parsed.success) return { status: "error", message: "Choose whether to start or stop the bot." };

    try {
        if (parsed.data === "running") {
            const account = await getPolymarketClientForUser(userId);
            if (account.status !== "ready") {
                return { status: "setup-required", message: "Connect Polymarket and add a signing key before starting the bot." };
            }
            await requestBotStart(userId, "tracked-trades");
            revalidatePath("/dashboard/settings");
            return { status: "success", message: "Bot start requested. It will start when the worker picks up the request." };
        }

        await requestBotStop(userId, "tracked-trades");
        revalidatePath("/dashboard/settings");
        return { status: "success", message: "Bot stop requested. The worker will stop it on its next check." };
    } catch {
        return { status: "error", message: "Could not update the bot request. Try again." };
    }
}
