import { Suspense } from "react";
import { getCurrentSession } from "@/lib/get-current-session";
import { getExploreQuery } from "@/lib/explore-settings";
import { getPolymarketAccountStatus, getSavedPolymarketApiCredentials } from "@/lib/polymarket-account";
import SettingsForms from "./SettingsForms";
import styles from "./Settings.module.css";

async function UserSettings() {
    const session = await getCurrentSession();
    const initialExplore = await getExploreQuery(session?.user.id);
    const credentialStatus = session?.user.id
        ? await getPolymarketAccountStatus(session.user.id)
        : { hasApiCredentials: false, hasSignerKey: false };
    const initialApiCredentials = session?.user.id
        ? await getSavedPolymarketApiCredentials(session.user.id)
        : null;
    return <SettingsForms
        initialExplore={initialExplore}
        initialUser={{ name: session?.user.name ?? "", email: session?.user.email ?? "" }}
        credentialStatus={credentialStatus}
        initialApiCredentials={initialApiCredentials}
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
