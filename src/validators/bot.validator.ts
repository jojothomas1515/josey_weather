import { z } from "zod";

export const SetBotDesiredStateSchema = z.object({
    botType: z.string().trim().min(1),
    desiredState: z.enum(["running", "stopped"]),
    // The mode shown when the button was pressed. Starting saves it as the bot's mode.
    mode: z.enum(["paper", "live"]),
});
