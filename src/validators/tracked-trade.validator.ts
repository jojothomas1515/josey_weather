import { z } from "zod";

const OrderIdSchema = z.string().trim().min(1, "Choose a Polymarket order to track.");

export const TrackPolymarketTradeSchema = z.discriminatedUnion("exitProfitMode", [
    z.object({
        orderId: OrderIdSchema,
        exitProfitMode: z.literal("percentage"),
        targetProfitPercent: z.coerce.number().positive("Enter a profit percentage greater than zero.").finite(),
    }),
    z.object({
        orderId: OrderIdSchema,
        exitProfitMode: z.literal("price_per_share"),
        targetProfitPricePerShare: z.coerce.number().positive("Enter a target price greater than zero.").max(1, "The target price cannot exceed $1 per share.").finite(),
    }),
]);

export const StopTrackingTradeSchema = z.object({
    tradeId: z.uuid("Choose a tracked trade to stop."),
});

export type TrackPolymarketTradeInput = z.infer<typeof TrackPolymarketTradeSchema>;
