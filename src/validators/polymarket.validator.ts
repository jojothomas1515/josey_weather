import { z } from "zod";

export const PolymarketPrivateKeySchema = z.string().trim().min(1, "Enter a private key to continue.");
