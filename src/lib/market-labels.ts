import "server-only";

import publicClient from "@/services/polymarket";

export type MarketLabel = { title: string; eventTitle: string | null; eventSlug: string | null };

/** Looks up market titles. Markets that cannot be loaded are left out. */
export async function getMarketLabels(conditionIds: string[]): Promise<Map<string, MarketLabel>> {
    const labels = new Map<string, MarketLabel>();
    const uniqueIds = [...new Set(conditionIds)];
    const batches: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += 50) {
        batches.push(uniqueIds.slice(index, index + 50));
    }

    const pages = await Promise.all(batches.map(async (ids) => {
        try {
            return await publicClient.client.listMarkets({ conditionIds: ids, closed: "any", pageSize: ids.length }).firstPage();
        } catch {
            return null;
        }
    }));

    for (const page of pages) {
        for (const market of page?.items ?? []) {
            if (!market.conditionId) continue;
            labels.set(market.conditionId, {
                title: market.groupItemTitle || market.question || "Polymarket market",
                eventTitle: market.events[0]?.title ?? null,
                eventSlug: market.events[0]?.slug ?? null,
            });
        }
    }

    return labels;
}
