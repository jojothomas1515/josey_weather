import { z } from "zod";

export const ExplorePreferenceSchema = z.object({
    explore: z.string().trim().min(1, "Enter an Explore search term."),
});
