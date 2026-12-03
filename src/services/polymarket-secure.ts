import "server-only";

import {
    createSecureClient,
    type SecureClient,
    type SecureClientOptions,
} from "@polymarket/client";
import { privateKey as createPrivateKeySigner } from "@polymarket/client/viem";

type OptionsWithoutSigner<T> = T extends { signer: unknown } ? Omit<T, "signer"> : never;
type PolyMarketSecureOptions = OptionsWithoutSigner<SecureClientOptions>;
type ApiCredentials = Awaited<ReturnType<typeof createSecureClient>>["credentials"];

/** Authenticated Polymarket client service. Keep instances on the server. */
export class PolyMarketSecure {
    private clientPromise: Promise<SecureClient> | undefined;
    private signerAddress: string | undefined;

    /**
     * Provide a signer from a trusted wallet adapter and, optionally, existing
     * API credentials or a wallet address. When credentials are omitted the SDK
     * authenticates with the signer and creates or derives API credentials.
     */
    constructor(private readonly options: PolyMarketSecureOptions = {}) {}

    /** Creates the SDK client on first use and reuses it for this signer. */
    async connect(privateKey: string): Promise<SecureClient> {
        if (!privateKey.trim()) throw new Error("A Polymarket private key is required.");

        const signer = createPrivateKeySigner(privateKey);
        const signerAddress = await signer.getAddress();
        if (this.clientPromise) {
            if (this.signerAddress !== signerAddress) {
                throw new Error("This Polymarket service instance is already connected to a different signer.");
            }
            return this.clientPromise;
        }

        this.signerAddress = signerAddress;
        this.clientPromise = createSecureClient({ ...this.options, signer });
        return this.clientPromise;
    }

    /**
     * Authenticates with the private key and returns the SDK-created or
     * derived API credentials. Treat the returned credentials as secrets.
     */
    async deriveOrCreateApiCredentials(privateKey: string): Promise<ApiCredentials> {
        const client = await this.connect(privateKey);
        return client.credentials;
    }
}
