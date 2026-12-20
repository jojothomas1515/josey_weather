import { listBotsForUser } from "@/bot/control";
import { getPolymarketAccountStatus } from "@/lib/polymarket-account";
import BotControls from "@/components/dashboard/trades/BotControls";
import styles from "@/app/dashboard/trades/Trades.module.css";

export default async function BotsSection({ userId }: { userId: string }) {
    const [bots, account] = await Promise.all([listBotsForUser(userId), getPolymarketAccountStatus(userId)]);
    const canStartLive = account.hasApiCredentials && account.hasSignerKey;

    return <section className={styles.botsSection} id="bots" aria-labelledby="bots-heading">
        <div className={styles.listHeading}>
            <h2 id="bots-heading">Bots</h2>
            <span>{bots.length} available</span>
        </div>
        <div className={styles.botGrid}>
            {bots.map((bot) => <BotControls key={bot.botType} bot={bot} canStartLive={canStartLive} />)}
        </div>
    </section>;
}
