'use client';

import { useActionState, useState } from "react";
import { changePassword, updateProfile, type AccountActionState } from "@/actions/account.actions";
import { savePolymarketCredentials, type PolymarketCredentialsActionState } from "@/actions/polymarket.actions";
import { saveExplorePreference, type ExplorePreferenceActionState } from "@/actions/settings.actions";
import styles from "./Settings.module.css";

const initialCredentialsState: PolymarketCredentialsActionState = {
    status: "idle",
    message: "",
};
const initialExploreState: ExplorePreferenceActionState = { status: "idle", message: "" };
const initialAccountState: AccountActionState = { status: "idle", message: "" };

function keepFormLocal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
}

export default function SettingsForms({ initialExplore, initialUser }: { initialExplore: string; initialUser: { name: string; email: string } }) {
    const [activeTab, setActiveTab] = useState<"polymarket" | "account">("polymarket");
    const [privateKey, setPrivateKey] = useState("");
    const [explore, setExplore] = useState(initialExplore);
    const [credentialsState, credentialsAction, credentialsPending] = useActionState(
        async (previousState: PolymarketCredentialsActionState, formData: FormData) => {
            const result = await savePolymarketCredentials(previousState, formData);
            if (result.status === "success") setPrivateKey("");
            return result;
        },
        initialCredentialsState,
    );
    const [exploreState, exploreAction, explorePending] = useActionState(saveExplorePreference, initialExploreState);
    const [profileState, profileAction, profilePending] = useActionState(updateProfile, initialAccountState);
    const [passwordState, passwordAction, passwordPending] = useActionState(changePassword, initialAccountState);

    const confirmingUpdate = credentialsState.status === "confirmation-required";

    return <div className={styles.page}>
        <header className={styles.heading}>
            <p className={styles.eyebrow}>Dashboard</p>
            <h1>Settings</h1>
            <p>Manage your market connection and weather preferences.</p>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Settings sections">
            <button id="polymarket-tab" type="button" role="tab" aria-selected={activeTab === "polymarket"} aria-controls="polymarket-panel" className={activeTab === "polymarket" ? styles.activeTab : ""} onClick={() => setActiveTab("polymarket")}>Polymarket credentials</button>
            <button id="account-tab" type="button" role="tab" aria-selected={activeTab === "account"} aria-controls="account-panel" className={activeTab === "account" ? styles.activeTab : ""} onClick={() => setActiveTab("account")}>Account</button>
        </div>

        {activeTab === "polymarket" && <div id="polymarket-panel" role="tabpanel" aria-labelledby="polymarket-tab">
        <section className={styles.section} aria-labelledby="polymarket-heading">
            <div className={styles.sectionHeading}>
                <span className={styles.step}>01</span>
                <div><h2 id="polymarket-heading">Polymarket connection</h2><p>Connect using your wallet private key to derive or create API credentials.</p></div>
            </div>
            <form className={styles.form} action={credentialsAction}>
                <label className={styles.full} htmlFor="private-key">
                    Wallet private key
                    <input
                        id="private-key"
                        name="privateKey"
                        type="password"
                        autoComplete="new-password"
                        placeholder="Paste private key"
                        value={privateKey}
                        onChange={(event) => setPrivateKey(event.target.value)}
                        required
                    />
                </label>
                {confirmingUpdate && <input type="hidden" name="confirmUpdate" value="yes" />}
                <div className={styles.formFooter}>
                    <span>The private key is used to sign credential creation and is never stored. API credentials are encrypted at rest.</span>
                    <button type="submit" disabled={credentialsPending}>
                        {credentialsPending ? "Connecting…" : confirmingUpdate ? "Replace credentials" : "Connect Polymarket"}
                    </button>
                </div>
                {credentialsState.message && <p className={`${styles.formMessage} ${credentialsState.status === "error" ? styles.formError : ""}`} role={credentialsState.status === "error" ? "alert" : "status"}>
                    {credentialsState.message}
                </p>}
            </form>
        </section>

        <section className={styles.section} aria-labelledby="explore-heading">
            <div className={styles.sectionHeading}>
                <span className={styles.step}>02</span>
                <div><h2 id="explore-heading">Explore preferences</h2><p>Choose the location and units for weather markets.</p></div>
            </div>
            <form className={styles.form} action={exploreAction}>
                <label className={styles.full} htmlFor="explore-query">Explore search text
                    <input id="explore-query" name="explore" value={explore} onChange={(event) => setExplore(event.target.value)} required />
                </label>
                <div className={styles.formFooter}><span>The dashboard search starts with this saved text. Searches typed on the dashboard are not saved.</span><button type="submit" disabled={explorePending}>{explorePending ? "Saving…" : "Save Explore text"}</button></div>
                {exploreState.message && <p className={`${styles.formMessage} ${exploreState.status === "error" ? styles.formError : ""}`} role={exploreState.status === "error" ? "alert" : "status"}>{exploreState.message}</p>}
            </form>

            <form className={styles.form} onSubmit={keepFormLocal}>
                <label htmlFor="location">Preferred location<input id="location" name="location" autoComplete="address-level2" placeholder="City or region" /></label>
                <label htmlFor="temperature-unit">Temperature unit<select id="temperature-unit" name="temperatureUnit" defaultValue="celsius"><option value="celsius">Celsius (°C)</option><option value="fahrenheit">Fahrenheit (°F)</option></select></label>
                <div className={styles.formFooter}><span>Location and unit preferences are not connected yet.</span><button type="submit">Save preferences</button></div>
            </form>
        </section>
        </div>}

        {activeTab === "account" && <div id="account-panel" role="tabpanel" aria-labelledby="account-tab">
            <section className={styles.section} aria-labelledby="profile-heading">
                <div className={styles.sectionHeading}><span className={styles.step}>01</span><div><h2 id="profile-heading">Personal information</h2><p>Update the name shown on your account.</p></div></div>
                <form className={styles.form} action={profileAction}>
                    <label htmlFor="profile-name">Name<input id="profile-name" name="name" defaultValue={initialUser.name} autoComplete="name" required maxLength={100} /></label>
                    <label htmlFor="profile-email">Email address<input id="profile-email" type="email" value={initialUser.email} readOnly aria-describedby="email-note" /></label>
                    <div className={styles.formFooter}><span id="email-note">Email changes require verification and aren’t enabled yet.</span><button type="submit" disabled={profilePending}>{profilePending ? "Saving…" : "Save profile"}</button></div>
                    {profileState.message && <p className={`${styles.formMessage} ${profileState.status === "error" ? styles.formError : ""}`} role={profileState.status === "error" ? "alert" : "status"}>{profileState.message}</p>}
                </form>
            </section>
            <section className={styles.section} aria-labelledby="password-heading">
                <div className={styles.sectionHeading}><span className={styles.step}>02</span><div><h2 id="password-heading">Change password</h2><p>Confirm your current password before choosing a new one.</p></div></div>
                <form className={styles.form} action={passwordAction}>
                    <label className={styles.full} htmlFor="current-password">Current password<input id="current-password" name="currentPassword" type="password" autoComplete="current-password" required /></label>
                    <label htmlFor="new-password">New password<input id="new-password" name="newPassword" type="password" autoComplete="new-password" minLength={8} required /></label>
                    <label htmlFor="confirm-password">Confirm new password<input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required /></label>
                    <div className={styles.formFooter}><span>Use at least 8 characters.</span><button type="submit" disabled={passwordPending}>{passwordPending ? "Updating…" : "Change password"}</button></div>
                    {passwordState.message && <p className={`${styles.formMessage} ${passwordState.status === "error" ? styles.formError : ""}`} role={passwordState.status === "error" ? "alert" : "status"}>{passwordState.message}</p>}
                </form>
            </section>
        </div>}
    </div>;
}
