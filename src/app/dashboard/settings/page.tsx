import { Suspense } from "react";
import { getCurrentSession } from "@/lib/get-current-session";
import { getExploreQuery } from "@/lib/explore-settings";
import { getPolymarketAccountStatus, getSavedPolymarketApiCredentials } from "@/lib/polymarket-account";
import { getBotRuntimeStatus } from "@/bot/control";
import SettingsForms from "./SettingsForms";
import styles from "./Settings.module.css";

async function UserSettings() {
    const session = await getCurrentSession();
    const userId = session?.user.id;
    const [initialExplore, credentialStatus, initialApiCredentials, initialBotStatus] = await Promise.all([
        getExploreQuery(userId),
        userId ? getPolymarketAccountStatus(userId) : Promise.resolve({ hasApiCredentials: false, hasSignerKey: false }),
        userId ? getSavedPolymarketApiCredentials(userId) : Promise.resolve(null),
        userId ? getBotRuntimeStatus(userId, "tracked-trades") : Promise.resolve({ desiredState: "stopped" as const, workerActive: false, lastError: null }),
    ]);
    return <SettingsForms
        initialExplore={initialExplore}
        initialUser={{ name: session?.user.name ?? "", email: session?.user.email ?? "" }}
        credentialStatus={credentialStatus}
        initialApiCredentials={initialApiCredentials}
        initialBotStatus={initialBotStatus}
    />;
}

function SettingsLoading() {
    return <div className={styles.page} aria-label="Loading settings" aria-busy="true">
        <p className={styles.eyebrow}>Dashboard</p>
        <h1>Settings</h1>
        <p>Loading your saved preferences…</p>
    </div>;
}

export default function SettingsPage() {
    return <main>
        <Suspense fallback={<SettingsLoading />}>
            <UserSettings />
        </Suspense>
    </main>;
}
