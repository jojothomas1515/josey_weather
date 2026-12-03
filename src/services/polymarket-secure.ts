import "server-only";

import {
    createSecureClient,
    type SecureClient,
    type SecureClientOptions,
} from "@polymarket/client";

/** Authenticated Polymarket client service. Keep instances on the server. */
export class PolyMarketSecure {
    private clientPromise: Promise<SecureClient> | undefined;

    /**
     * Provide a signer from a trusted wallet adapter and, optionally, existing
     * API credentials or a wallet address. When credentials are omitted the SDK
     * authenticates with the signer and creates or derives API credentials.
     */
    constructor(private readonly options: SecureClientOptions) {}

    /** Creates the SDK client on first use and reuses it for this instance. */
    connect(): Promise<SecureClient> {
        this.clientPromise ??= createSecureClient(this.options);
        return this.clientPromise;
    }
}
