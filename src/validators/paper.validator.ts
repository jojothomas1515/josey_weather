import { z } from "zod";

export const PlacePaperOrderSchema = z.object({
    requestId: z.uuid(),
    marketId: z.string().trim().min(1),
    assetId: z.string().trim().min(1),
    outcome: z.enum(["yes", "no"]),
    amountMode: z.enum(["usd", "shares"]),
    amount: z.string().trim().regex(/^\d{0,9}(\.\d{1,6})?$/, "Enter an amount with up to 6 decimal places.")
        .refine((value) => Number(value) > 0, "Enter an amount greater than zero."),
});

export const ExitPaperPositionSchema = z.object({
    assetId: z.string().trim().min(1, "Choose a position to exit."),
});

export const PaperOrderIdSchema = z.uuid();

export const ResetPaperAccountSchema = z.object({
    startingBalance: z.string().trim()
        .regex(/^\d{1,6}(\.\d{1,2})?$/, "Enter a starting balance in dollars and cents.")
        .refine(
            (value) => Number(value) >= 10 && Number(value) <= 100_000,
            "Choose a starting balance between $10 and $100,000.",
        ),
});
