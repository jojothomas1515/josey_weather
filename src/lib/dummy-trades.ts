type PolymarketOpenOrder = {
    id: string;
    assetId: string;
    tokenId: string;
    conditionId: string;
    owner: string;
    makerAddress: string;
    side: "BUY" | "SELL";
    price: string;
    originalSize: string;
    sizeMatched: string;
    outcome: string;
    orderType: "GTC" | "GTD" | "FOK" | "FAK";
    status: string;
    associateTrades: string[];
    createdAt: string;
    expiresAt?: string;
};

type PolymarketLiveOrderEvent = {
    topic: "user";
    type: "order";
    payload: {
        id: string;
        owner: string;
        assetId: string;
        tokenId: string;
        conditionId: string;
        market: string;
        side: "BUY" | "SELL";
        orderOwner: string;
        originalSize: string;
        sizeMatched: string;
        price: string;
        associateTrades: string[];
        outcome: string;
        orderEventType: "PLACEMENT" | "UPDATE" | "CANCELLATION";
        createdAt: string;
        expiresAt: string;
        orderType: "GTC" | "GTD" | "FOK" | "FAK";
        status: "LIVE" | "MATCHED" | "DELAYED" | "UNMATCHED" | "CANCELED" | "INVALID";
        makerAddress: string;
        timestamp: number;
    };
};

export type DashboardTrade = {
    eventTitle: string;
    marketQuestion: string;
    order: PolymarketOpenOrder;
    liveOrder: PolymarketLiveOrderEvent;
};

const owner = "0x8f3a...4c21";
const makerAddress = "0x8f3a...4c21";

export const dummyTrades: DashboardTrade[] = [
    {
        eventTitle: "High temperature in Chicago today?",
        marketQuestion: "Will the high temperature reach 70°F?",
        order: {
            id: "0x7a41d2e9b6c8f301",
            assetId: "987654321001",
            tokenId: "987654321001",
            conditionId: "0x04b9f2c3d5e7a810",
            owner,
            makerAddress,
            side: "BUY",
            price: "0.62",
            originalSize: "100",
            sizeMatched: "35",
            outcome: "Yes",
            orderType: "GTC",
            status: "LIVE",
            associateTrades: ["trade-demo-001"],
            createdAt: "2026-12-03T08:15:00.000Z",
            expiresAt: "2026-12-04T00:00:00.000Z",
        },
        liveOrder: {
            topic: "user",
            type: "order",
            payload: {
                id: "0x7a41d2e9b6c8f301",
                owner,
                assetId: "987654321001",
                tokenId: "987654321001",
                conditionId: "0x04b9f2c3d5e7a810",
                market: "0x04b9f2c3d5e7a810",
                side: "BUY",
                orderOwner: owner,
                originalSize: "100",
                sizeMatched: "35",
                price: "0.62",
                associateTrades: ["trade-demo-001"],
                outcome: "Yes",
                orderEventType: "UPDATE",
                createdAt: "2026-12-03T08:15:00.000Z",
                expiresAt: "2026-12-04T00:00:00.000Z",
                orderType: "GTC",
                status: "LIVE",
                makerAddress,
                timestamp: 1796285700000,
            },
        },
    },
    {
        eventTitle: "Highest temperature in New York today?",
        marketQuestion: "Will the high temperature be above 55°F?",
        order: {
            id: "0x1c9d7e5f3a2b8046",
            assetId: "987654321002",
            tokenId: "987654321002",
            conditionId: "0x13d8a6b2c4e9f701",
            owner,
            makerAddress,
            side: "BUY",
            price: "0.48",
            originalSize: "75",
            sizeMatched: "0",
            outcome: "Yes",
            orderType: "GTD",
            status: "LIVE",
            associateTrades: [],
            createdAt: "2026-12-03T09:02:00.000Z",
            expiresAt: "2026-12-04T00:00:00.000Z",
        },
        liveOrder: {
            topic: "user",
            type: "order",
            payload: {
                id: "0x1c9d7e5f3a2b8046",
                owner,
                assetId: "987654321002",
                tokenId: "987654321002",
                conditionId: "0x13d8a6b2c4e9f701",
                market: "0x13d8a6b2c4e9f701",
                side: "BUY",
                orderOwner: owner,
                originalSize: "75",
                sizeMatched: "0",
                price: "0.48",
                associateTrades: [],
                outcome: "Yes",
                orderEventType: "PLACEMENT",
                createdAt: "2026-12-03T09:02:00.000Z",
                expiresAt: "2026-12-04T00:00:00.000Z",
                orderType: "GTD",
                status: "LIVE",
                makerAddress,
                timestamp: 1796288520000,
            },
        },
    },
    {
        eventTitle: "Temperature in Miami tomorrow?",
        marketQuestion: "Will the high temperature reach 80°F?",
        order: {
            id: "0x5f02a8c1d4e7936b",
            assetId: "987654321003",
            tokenId: "987654321003",
            conditionId: "0x2fa71c8d5b0e4396",
            owner,
            makerAddress,
            side: "BUY",
            price: "0.71",
            originalSize: "50",
            sizeMatched: "18",
            outcome: "No",
            orderType: "GTC",
            status: "LIVE",
            associateTrades: ["trade-demo-003"],
            createdAt: "2026-12-03T10:26:00.000Z",
            expiresAt: "2026-12-05T00:00:00.000Z",
        },
        liveOrder: {
            topic: "user",
            type: "order",
            payload: {
                id: "0x5f02a8c1d4e7936b",
                owner,
                assetId: "987654321003",
                tokenId: "987654321003",
                conditionId: "0x2fa71c8d5b0e4396",
                market: "0x2fa71c8d5b0e4396",
                side: "BUY",
                orderOwner: owner,
                originalSize: "50",
                sizeMatched: "18",
                price: "0.71",
                associateTrades: ["trade-demo-003"],
                outcome: "No",
                orderEventType: "UPDATE",
                createdAt: "2026-12-03T10:26:00.000Z",
                expiresAt: "2026-12-05T00:00:00.000Z",
                orderType: "GTC",
                status: "LIVE",
                makerAddress,
                timestamp: 1796293560000,
            },
        },
    },
];
