import "server-only";

import {
    AssetType,
    createSecureClient,
    InsufficientLiquidityError,
    OrderSide,
    OrderType,
    SigningError,
    UserInputError,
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

/** True for errors thrown while an order is being prepared, which means it never reached Polymarket. */
export function wasOrderNeverSent(error: unknown): boolean {
    return error instanceof UserInputError || error instanceof InsufficientLiquidityError || error instanceof SigningError;
}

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

export type PolymarketFilledBuyOrder = {
    orderId: string;
    assetId: string;
    conditionId: string;
    outcome: string;
    filledShares: string;
    averagePrice: string;
    lastFilledAt: string;
};

export type PolymarketPosition = {
    assetId: string;
    conditionId: string;
    outcome: string | null;
    title: string | null;
    eventSlug: string | null;
    shares: string;
    /** What the shares still held cost, including fees. */
    cost: string;
    price: string;
    resolved: boolean;
};

type AccountTrade = Awaited<ReturnType<SecureClient["listAccountTrades"]>> extends AsyncIterable<infer TPage>
    ? TPage extends { items: infer TTrades } ? TTrades extends Array<infer TTrade> ? TTrade : never : never
    : never;

function aggregateBuyFills(accountTrades: AccountTrade[], onlyOrderId?: string) {
    const fills = new Map<string, { orderId: string; assetId: string; conditionId: string; outcome: string; shares: number; notional: number; lastFilledAt: string }>();

    const addFill = (orderId: string, assetId: string, conditionId: string, outcome: string, sharesText: string, priceText: string, filledAt: string) => {
        if (onlyOrderId && orderId !== onlyOrderId) return;
        const shares = Number(sharesText);
        const price = Number(priceText);
        if (!Number.isFinite(shares) || shares <= 0 || !Number.isFinite(price) || price <= 0) return;
        const existing = fills.get(orderId) ?? { orderId, assetId, conditionId, outcome, shares: 0, notional: 0, lastFilledAt: filledAt };
        existing.shares += shares;
        existing.notional += shares * price;
        if (Date.parse(filledAt) > Date.parse(existing.lastFilledAt)) existing.lastFilledAt = filledAt;
        fills.set(orderId, existing);
    };

    for (const trade of accountTrades) {
        if (trade.status === "TRADE_STATUS_FAILED") continue;
        const filledAt = trade.matchedAt || trade.updatedAt;
        if (trade.traderSide === "TAKER") {
            if (trade.side === "BUY") {
                addFill(trade.takerOrderId, trade.assetId, trade.conditionId, trade.outcome, trade.size, trade.price, filledAt);
            }
            continue;
        }

        for (const makerOrder of trade.makerOrders) {
            if (makerOrder.owner === trade.owner && makerOrder.side === "BUY") {
                addFill(makerOrder.orderId, makerOrder.assetId, trade.conditionId, makerOrder.outcome, makerOrder.matchedAmount, makerOrder.price, filledAt);
            }
        }
    }

    return [...fills.values()].map((fill): PolymarketFilledBuyOrder => ({
        orderId: fill.orderId,
        assetId: fill.assetId,
        conditionId: fill.conditionId,
        outcome: fill.outcome,
        filledShares: String(fill.shares),
        averagePrice: String(fill.notional / fill.shares),
        lastFilledAt: fill.lastFilledAt,
    }));
}

type AccountPosition = Awaited<ReturnType<ReturnType<SecureClient["listPositions"]>["firstPage"]>>["items"][number];

export function toPolymarketPosition(position: AccountPosition): PolymarketPosition {
    return {
        assetId: position.assetId,
        conditionId: position.conditionId,
        outcome: position.outcome ?? null,
        title: position.title ?? null,
        eventSlug: position.eventSlug ?? null,
        shares: position.currentSize,
        cost: position.totalCostUsdc,
        price: position.currentPrice,
        resolved: position.redeemable,
    };
}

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

    /** Streams this account's own order and trade events. It only listens. */
    async subscribeToAccount(privateKey: string) {
        const client = await this.connect(privateKey);
        return client.subscribe([{ topic: "user" }]);
    }

    async getBuyPrice(privateKey: string, assetId: string): Promise<string> {
        const client = await this.connect(privateKey);
        return client.fetchPrice({ assetId, side: OrderSide.BUY });
    }

    async listRecentFilledBuyOrders(privateKey: string): Promise<PolymarketFilledBuyOrder[]> {
        const client = await this.connect(privateKey);
        const page = await client.listAccountTrades().firstPage();
        return aggregateBuyFills(page.items).sort((a, b) => Date.parse(b.lastFilledAt) - Date.parse(a.lastFilledAt));
    }

    /** Lists held positions, largest value first. Includes resolved winners not redeemed yet, but not worthless losers. */
    async listOpenPositions(privateKey: string): Promise<PolymarketPosition[]> {
        const client = await this.connect(privateKey);
        const page = await client.listPositions({ pageSize: 200 }).firstPage();
        return page.items.map(toPolymarketPosition).filter((position) => !position.resolved || Number(position.price) > 0);
    }

    async getCurrentPositionSize(privateKey: string, assetId: string, conditionId: string): Promise<number> {
        const client = await this.connect(privateKey);
        const pages = client.listPositions({ conditionId, pageSize: 100 });
        for await (const page of pages) {
            const position = page.items.find((item) => item.assetId === assetId);
            if (position) {
                const size = Number(position.currentSize);
                return Number.isFinite(size) && size > 0 ? size : 0;
            }
        }
        return 0;
    }

    async fetchOrder(privateKey: string, orderId: string) {
        const client = await this.connect(privateKey);
        return client.fetchOrder({ orderId });
    }

    async placeMarketSellOrder(
        privateKey: string,
        assetId: string,
        shares: number,
        minPrice: number,
    ): Promise<OrderResponse> {
        if (!Number.isFinite(shares) || shares <= 0) {
            throw new Error("A positive share amount is required to sell.");
        }
        if (!Number.isFinite(minPrice) || minPrice <= 0 || minPrice > 1) {
            throw new Error("A valid minimum sell price is required.");
        }

        const client = await this.connect(privateKey);
        return client.placeMarketOrder({
            assetId,
            shares,
            minPrice,
            side: OrderSide.SELL,
            orderType: OrderType.FOK,
        });
    }

    async getFilledBuyOrder(privateKey: string, orderId: string): Promise<PolymarketFilledBuyOrder | null> {
        const client = await this.connect(privateKey);
        const pages = client.listAccountTrades();
        const matchingTrades: AccountTrade[] = [];
        for await (const page of pages) {
            matchingTrades.push(...page.items.filter((trade) =>
                trade.takerOrderId === orderId || trade.makerOrders.some((makerOrder) => makerOrder.orderId === orderId),
            ));
        }
        return aggregateBuyFills(matchingTrades, orderId)[0] ?? null;
    }

    /** Every filled buy of one outcome, newest first. */
    async listFilledBuys(privateKey: string, assetId: string, conditionId: string): Promise<PolymarketFilledBuyOrder[]> {
        const client = await this.connect(privateKey);
        const trades: AccountTrade[] = [];
        // By market, because a buy can be matched against a trade of the opposite outcome.
        for await (const page of client.listAccountTrades({ market: conditionId })) trades.push(...page.items);
        return aggregateBuyFills(trades)
            .filter((buy) => buy.assetId === assetId)
            .sort((a, b) => Date.parse(b.lastFilledAt) - Date.parse(a.lastFilledAt));
    }

    async isOrderOpen(privateKey: string, orderId: string): Promise<boolean> {
        const client = await this.connect(privateKey);
        const paginator = client.account.walletType === WalletType.DEPOSIT_WALLET
            ? client.listWalletOpenOrders()
            : client.listOpenOrders();
        for await (const page of paginator) {
            if (page.items.some((order) => order.id === orderId)) return true;
        }
        return false;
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

    /** Places a resting buy. Without an expiration it stays open until it fills or is cancelled. */
    async placeLimitBuyOrder(
        privateKey: string,
        order: { assetId: string; price: number; shares: number; expiration?: number },
    ): Promise<OrderResponse> {
        const client = await this.connect(privateKey);
        return client.placeLimitOrder({
            assetId: order.assetId,
            price: order.price,
            size: order.shares,
            side: OrderSide.BUY,
            ...(order.expiration === undefined ? {} : { expiration: order.expiration }),
        });
    }

    /** Returns whether Polymarket confirmed that this order was cancelled. */
    async cancelOrder(privateKey: string, orderId: string): Promise<boolean> {
        const client = await this.connect(privateKey);
        const result = client.account.walletType === WalletType.DEPOSIT_WALLET
            ? await client.cancelWalletOrders({ orderIds: [orderId] })
            : await client.cancelOrder({ orderId });
        return result.canceled.some((canceledId) => canceledId === orderId);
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
