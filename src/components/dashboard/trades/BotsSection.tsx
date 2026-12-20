import type { UserBot } from "@/bot/control";
import BotControls from "@/components/dashboard/trades/BotControls";
import styles from "@/app/dashboard/trades/Trades.module.css";

export default function BotsSection({ bots, canStart }: { bots: UserBot[]; canStart: boolean }) {
    return <section className={styles.botsSection} id="bots" aria-labelledby="bots-heading">
        <div className={styles.listHeading}>
            <h2 id="bots-heading">Bots</h2>
            <span>{bots.length} available</span>
        </div>
        <div className={styles.botGrid}>
            {bots.map((bot) => <BotControls key={bot.botType} bot={bot} canStart={canStart} />)}
        </div>
    </section>;
}
