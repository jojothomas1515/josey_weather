import {createPublicClient, type Market, type PublicClient, SearchSort} from "@polymarket/client";


export class PolyMarketPublic {
    public client: PublicClient;

    constructor() {
        this.client = createPublicClient();
    }

    searchMarket(search: string) {

        return this.client.search({
            q: search,
            eventsTag: ["weather"],
            sort: SearchSort.Liquidity,
        })

    }

    /** Fetches markets in any state. The SDK returns only open markets unless closed ones are requested. */
    async getMarketsByConditionIds(conditionIds: string[]): Promise<Market[]> {
        const ids = [...new Set(conditionIds)];
        const markets: Market[] = [];
        for (let index = 0; index < ids.length; index += 50) {
            const batch = ids.slice(index, index + 50);
            const page = await this.client.listMarkets({
                conditionIds: batch,
                closed: "any",
                pageSize: batch.length,
            }).firstPage();
            markets.push(...page.items);
        }
        return markets;
    }

    async getOrderBook(assetId: string) {
        return this.client.fetchOrderBook({assetId});
    }

    async getWeatherEvents() {
        const page = this.client.search({
            q: "temperature",
            eventsTag: ["weather"],
            eventsStatus: "active",
            sort: SearchSort.Volume24Hr,
            pageSize: 10,
        });
        const result = await page.firstPage();
        return result.items.events
            .filter((event) => /temperature|temp\b/i.test([
                event.title ?? "",
                event.description ?? "",
                ...event.markets.map((market) => market.groupItemTitle ?? ""),
            ].join(" ")))
            .slice(0, 3);
    }

    async getEvent({slug, id}: { slug?: string, id?: string }) {
        if (id) return await this.client.fetchEvent({id: id})
        if (!slug) return;
        return await this.client.fetchEvent({
            slug: slug,
        })
    }
}

export default new PolyMarketPublic();
