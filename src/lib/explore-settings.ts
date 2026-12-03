import "server-only";

import { eq } from "drizzle-orm";
import db from "@/lib/drizzle";
import { settings } from "@/db/schema/settings";

export const DEFAULT_EXPLORE_QUERY = "temperature";

export async function getExploreQuery(userId?: string) {
    if (!userId) return DEFAULT_EXPLORE_QUERY;

    const [userSettings] = await db
        .select({ explore: settings.explore })
        .from(settings)
        .where(eq(settings.userId, userId))
        .limit(1);

    return userSettings?.explore ?? DEFAULT_EXPLORE_QUERY;
}
