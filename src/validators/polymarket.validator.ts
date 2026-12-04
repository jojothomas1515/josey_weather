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

export const PlacePolymarketOrderSchema = z.object({
    eventSlug: z.string().trim().min(1),
    marketId: z.string().trim().min(1),
    assetId: z.string().trim().min(1),
    outcome: z.enum(["yes", "no"]),
    amountMode: z.enum(["usd", "shares"]),
    amount: z.coerce.number().positive("Enter an amount greater than zero.").finite(),
});
