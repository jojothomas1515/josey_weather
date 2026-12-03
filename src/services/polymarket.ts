import {createPublicClient, type PublicClient, SearchSort} from "@polymarket/client";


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
        await new Promise((e, r) => setTimeout(() => {e(1)
        }, 3000))
        if (id) return await this.client.fetchEvent({id: id})
        if (!slug) return;
        return await this.client.fetchEvent({
            slug: slug,
        })
    }
}

export default new PolyMarketPublic();
