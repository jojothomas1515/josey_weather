import { z } from "zod";

const OrderIdSchema = z.string().trim().min(1, "Choose a Polymarket order to track.");
const PositionAssetIdSchema = z.string().trim().min(1, "Choose a position to track.");

const PercentageTargetSchema = z.object({
    exitProfitMode: z.literal("percentage"),
    targetProfitPercent: z.coerce.number().positive("Enter a profit percentage greater than zero.").finite(),
});

const PriceTargetSchema = z.object({
    exitProfitMode: z.literal("price_per_share"),
    targetProfitPricePerShare: z.coerce.number().positive("Enter a target price greater than zero.").max(1, "The target price cannot exceed $1 per share.").finite(),
});

export const TrackPolymarketTradeSchema = z.discriminatedUnion("exitProfitMode", [
    PercentageTargetSchema.extend({ orderId: OrderIdSchema }),
    PriceTargetSchema.extend({ orderId: OrderIdSchema }),
]);

export const TrackPositionSchema = z.discriminatedUnion("exitProfitMode", [
    PercentageTargetSchema.extend({ assetId: PositionAssetIdSchema }),
    PriceTargetSchema.extend({ assetId: PositionAssetIdSchema }),
]);

export const StopTrackingTradeSchema = z.object({
    tradeId: z.uuid("Choose a tracked trade to stop."),
});

export type TrackPolymarketTradeInput = z.infer<typeof TrackPolymarketTradeSchema>;
