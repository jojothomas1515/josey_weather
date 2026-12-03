"use server";

import db from "@/lib/drizzle";
import { getCurrentSession } from "@/lib/get-current-session";
import { settings } from "@/db/schema/settings";
import { ExplorePreferenceSchema } from "@/validators/settings.validator";

export type ExplorePreferenceActionState = {
    status: "idle" | "success" | "error";
    message: string;
};

export async function saveExplorePreference(
    _previousState: ExplorePreferenceActionState,
    formData: FormData,
): Promise<ExplorePreferenceActionState> {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    if (!userId) return { status: "error", message: "Sign in to save your Explore search text." };

    const parsed = ExplorePreferenceSchema.safeParse({ explore: formData.get("explore") });
    if (!parsed.success) {
        return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter a search term." };
    }

    try {
        await db.insert(settings)
            .values({ userId, explore: parsed.data.explore })
            .onConflictDoUpdate({
                target: settings.userId,
                set: { explore: parsed.data.explore },
            });
        return { status: "success", message: "Explore search text saved." };
    } catch {
        return { status: "error", message: "Could not save your Explore search text. Try again." };
    }
}
