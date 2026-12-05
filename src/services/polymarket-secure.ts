import "server-only";

import {
    AssetType,
    createSecureClient,
    OrderSide,
    OrderType,
    WalletType,
    type SecureClient,
    type SecureClientOptions,
} from "@polymarket/client";
import { privateKey as createPrivateKeySigner } from "@polymarket/client/viem";
import { fetchBalanceAllowance } from "@polymarket/client/actions";
import { formatUnits } from "viem";

type OptionsWithoutSigner<T> = T extends { signer: unknown } ? Omit<T, "signer"> : never;
type PolyMarketSecureOptions = OptionsWithoutSigner<SecureClientOptions>;
type ApiCredentials = Awaited<ReturnType<typeof createSecureClient>>["credentials"];
type OrderResponse = Awaited<ReturnType<SecureClient["placeMarketOrder"]>>;

export type PolymarketOpenOrder = {
    id: string;
    assetId: string;
    conditionId: string;
    side: string;
    price: string;
    originalSize: string;
    sizeMatched: string;
    outcome: string;
    orderType: string;
    status: string;
    createdAt: string;
    expiresAt?: string;
};

export function toPolymarketApiCredentials(credentials: { key: string; secret: string; passphrase: string }): ApiCredentials {
    return {
        ...credentials,
        key: credentials.key as ApiCredentials["key"],
    };
}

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

    async getCollateralBalance(privateKey: string): Promise<string> {
        const client = await this.connect(privateKey);
        const result = await fetchBalanceAllowance(client, { assetType: AssetType.COLLATERAL });
        return formatUnits(BigInt(result.balance), 6);
    }

    async getBuyPrice(privateKey: string, assetId: string): Promise<string> {
        const client = await this.connect(privateKey);
        return client.fetchPrice({ assetId, side: OrderSide.BUY });
    }

    async listOpenOrders(privateKey: string) {
        const client = await this.connect(privateKey);
        const paginator = client.account.walletType === WalletType.DEPOSIT_WALLET
            ? client.listWalletOpenOrders()
            : client.listOpenOrders();
        const orders: PolymarketOpenOrder[] = [];
        let limitReached = false;

        for await (const page of paginator) {
            orders.push(...page.items);
            limitReached ||= page.limitReached ?? false;
        }

        return { orders, limitReached };
    }

    async placeMarketOrder(privateKey: string, assetId: string, amount: number): Promise<OrderResponse> {
        const client = await this.connect(privateKey);
        return client.placeMarketOrder({
            assetId,
            amount,
            side: OrderSide.BUY,
            orderType: OrderType.FOK,
        });
    }

    async placeMarketableLimitOrder(
        privateKey: string,
        assetId: string,
        amount: number,
        buyPrice: number,
    ): Promise<OrderResponse> {
        if (!Number.isFinite(buyPrice) || buyPrice <= 0 || buyPrice > 1) {
            throw new Error("A current buy quote is unavailable for this outcome.");
        }

        const maxPrice = Math.min(1, Math.round((buyPrice + 0.01) * 10_000) / 10_000);

        const client = await this.connect(privateKey);
        return client.placeMarketOrder({
            assetId,
            amount,
            maxPrice,
            side: OrderSide.BUY,
            orderType: OrderType.FOK,
        });
    }
}
