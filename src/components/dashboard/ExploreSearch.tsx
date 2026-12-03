import { getCurrentSession } from "@/lib/get-current-session";
import { getExploreQuery } from "@/lib/explore-settings";
import { SearchBar } from "@/components/dashboard/SearchBar";

export async function ExploreSearch() {
    const session = await getCurrentSession();
    const query = await getExploreQuery(session?.user.id);
    return <SearchBar initialQuery={query} />;
}
