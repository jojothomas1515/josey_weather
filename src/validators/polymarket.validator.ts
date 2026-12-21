import { z } from "zod";

export const PolymarketPrivateKeySchema = z.string().trim().min(1, "Enter a private key to continue.");

const ApiCredentialFieldsSchema = z.object({
    apiKey: z.string().trim().min(1, "Enter the Polymarket API key."),
    secret: z.string().trim().min(1, "Enter the Polymarket API secret."),
    passphrase: z.string().trim().min(1, "Enter the Polymarket API passphrase."),
});

export const SavePolymarketCredentialsSchema = z.discriminatedUnion("mode", [
    z.object({
        mode: z.literal("derive"),
        privateKey: PolymarketPrivateKeySchema,
    }),
    ApiCredentialFieldsSchema.extend({
        mode: z.literal("manual"),
        privateKey: PolymarketPrivateKeySchema,
    }),
]);

export const LimitOrderExpirySchema = z.enum(["gtc", "1h", "24h", "7d"]);

export type LimitOrderExpiry = z.infer<typeof LimitOrderExpirySchema>;

const OrderFieldsSchema = z.object({
    eventSlug: z.string().trim().min(1),
    marketId: z.string().trim().min(1),
    assetId: z.string().trim().min(1),
    outcome: z.enum(["yes", "no"]),
    amountMode: z.enum(["usd", "shares"]),
    amount: z.coerce.number().positive("Enter an amount greater than zero.").finite(),
});

export const PlacePolymarketOrderSchema = z.discriminatedUnion("orderType", [
    OrderFieldsSchema.extend({ orderType: z.literal("market") }),
    OrderFieldsSchema.extend({
        orderType: z.literal("limit"),
        limitPriceCents: z.coerce.number().positive("Enter a limit price greater than zero.").finite(),
        expiry: LimitOrderExpirySchema,
    }),
]);

export const ExitLivePositionSchema = z.object({
    assetId: z.string().trim().min(1, "Choose a position to exit."),
    minPriceCents: z.coerce.number("Enter a minimum price.").positive("Enter a minimum price greater than zero.").finite(),
});

export const CancelPolymarketOrderSchema = z.object({
    orderId: z.string().trim().min(1, "Choose an order to cancel."),
});
