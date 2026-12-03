'use client';

import styles from "./Settings.module.css";

function keepFormLocal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
}

export default function SettingsForms() {
    return <div className={styles.page}>
        <header className={styles.heading}>
            <p className={styles.eyebrow}>Dashboard</p>
            <h1>Settings</h1>
            <p>Manage your market connection, wallet, and weather preferences.</p>
        </header>

        <div className={styles.notice}>These forms are a preview. Values are not saved or sent anywhere.</div>

        <section className={styles.section} aria-labelledby="polymarket-heading">
            <div className={styles.sectionHeading}>
                <span className={styles.step}>01</span>
                <div><h2 id="polymarket-heading">Polymarket connection</h2><p>Enter your API credentials to connect your account.</p></div>
            </div>
            <form className={styles.form} onSubmit={keepFormLocal}>
                <label className={styles.full} htmlFor="api-key">API key<input id="api-key" name="apiKey" autoComplete="off" placeholder="Enter your API key" /></label>
                <label htmlFor="api-secret">API secret<input id="api-secret" name="apiSecret" type="password" autoComplete="new-password" placeholder="Enter your API secret" /></label>
                <label htmlFor="api-passphrase">Passphrase<input id="api-passphrase" name="apiPassphrase" type="password" autoComplete="new-password" placeholder="Enter your passphrase" /></label>
                <div className={styles.formFooter}><span>Credentials will only be verified in this preview.</span><button type="submit">Verify credentials</button></div>
            </form>
        </section>

        <section className={styles.section} aria-labelledby="wallet-heading">
            <div className={styles.sectionHeading}>
                <span className={styles.step}>02</span>
                <div><h2 id="wallet-heading">Wallet private key</h2><p>Set the wallet key used for market actions.</p></div>
            </div>
            <form className={styles.form} onSubmit={keepFormLocal}>
                <label className={styles.full} htmlFor="private-key">Private key<input id="private-key" name="privateKey" type="password" autoComplete="new-password" placeholder="Paste private key" /></label>
                <div className={styles.formFooter}><span>Your key is not stored or transmitted by this page.</span><button type="submit">Set private key</button></div>
            </form>
        </section>

        <section className={styles.section} aria-labelledby="explore-heading">
            <div className={styles.sectionHeading}>
                <span className={styles.step}>03</span>
                <div><h2 id="explore-heading">Explore preferences</h2><p>Choose the location and units for weather markets.</p></div>
            </div>
            <form className={styles.form} onSubmit={keepFormLocal}>
                <label htmlFor="location">Preferred location<input id="location" name="location" autoComplete="address-level2" placeholder="City or region" /></label>
                <label htmlFor="temperature-unit">Temperature unit<select id="temperature-unit" name="temperatureUnit" defaultValue="celsius"><option value="celsius">Celsius (°C)</option><option value="fahrenheit">Fahrenheit (°F)</option></select></label>
                <div className={styles.formFooter}><span>Used to tailor the markets shown in Explore.</span><button type="submit">Save preferences</button></div>
            </form>
        </section>
    </div>;
}
