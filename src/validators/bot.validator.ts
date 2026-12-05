import { z } from "zod";

export const TrackedTradesBotDesiredStateSchema = z.enum(["running", "stopped"]);

export type TrackedTradesBotDesiredState = z.infer<typeof TrackedTradesBotDesiredStateSchema>;
