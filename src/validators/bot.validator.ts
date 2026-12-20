import { z } from "zod";

export const SetBotDesiredStateSchema = z.object({
    botType: z.string().trim().min(1),
    desiredState: z.enum(["running", "stopped"]),
    // The mode shown when the button was pressed, so an out-of-date page cannot start the wrong one.
    mode: z.enum(["paper", "live"]),
});

export const SetBotModeSchema = z.object({
    botType: z.string().trim().min(1),
    mode: z.enum(["paper", "live"]),
});
