import { z } from "zod";

export const AccountUpdatesModeSchema = z.enum(["paper", "live"]);
