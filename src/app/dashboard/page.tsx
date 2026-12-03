import styles from "./Dashboard.module.css";
import { Suspense } from "react";
import { WeatherEventList, WeatherEventListSkeleton } from "@/components/dashboard/WeatherEventList";
import { ExploreSearch } from "@/components/dashboard/ExploreSearch";
import { SearchBarSkeleton } from "@/components/dashboard/SearchBar";

export default async function DashboardPage() {
    return <main className={styles.main}>
        <div className={styles.intro}>
            <p className={styles.eyebrow}>Weather markets</p>
            <h1>What&apos;s happening in the forecast?</h1>
            <p>Search active weather markets and explore their conditions.</p>
        </div>
        <Suspense fallback={<SearchBarSkeleton />}>
            <ExploreSearch />
        </Suspense>
        <Suspense fallback={<WeatherEventListSkeleton />}>
            <WeatherEventList />
        </Suspense>
    </main>
}
