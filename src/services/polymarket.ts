import {createPublicClient} from "@polymarket/client"

export function SearchMarket(search: string) {
    const client = createPublicClient();

    return client.search({
        q: search,
        eventsTag: ["weather"]
    })

}
