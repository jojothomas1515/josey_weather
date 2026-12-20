import { z } from "zod";

export const SetBotDesiredStateSchema = z.object({
    botType: z.string().trim().min(1),
    desiredState: z.enum(["running", "stopped"]),
});
