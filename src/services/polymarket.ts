import {createPublicClient, PublicClient} from "@polymarket/client"


export class PolyMarketPublic {
    public client: PublicClient;

    constructor() {
        this.client = createPublicClient();
    }

    searchMarket(search: string) {

        return this.client.search({
            q: search,
            eventsTag: ["weather"]
        })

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