import Image from "next/image";
import Link from "next/link";
import publicClient from "@/services/polymarket";
import styles from "./WeatherEventList.module.css";

export async function WeatherEventList() {
    const events = await publicClient.getWeatherEvents();

    return <section className={styles.section} aria-labelledby="weather-events-heading">
        <div className={styles.heading}>
            <div>
                <p className={styles.eyebrow}>Explore</p>
            </div>
            <span className={styles.count}>Showing {events.length}</span>
        </div>
        {events.length ? <div className={styles.list}>
            {events.map((event) => {
                const featuredMarket = [...event.markets].sort((a, b) =>
                    Number(b.outcomes.yes.price) - Number(a.outcomes.yes.price))[0];
                return <Link href={`/dashboard/event/${event.slug}`} className={styles.card} key={event.id}>
                    <div className={styles.image}>
                        {event.image && <Image src={event.image} alt="" width={72} height={72} />}
                    </div>
                    <div className={styles.details}>
                        <h3>{event.title}</h3>
                        <p>{[featuredMarket?.groupItemTitle || "Temperature forecast"].filter(Boolean).join(" · ")}</p>
                    </div>
                    {featuredMarket && <div className={styles.price}>
                        <strong>{(Number(featuredMarket.outcomes.yes.price) * 100).toFixed(1)}%</strong>
                        <span>YES</span>
                    </div>}
                    <span className={styles.arrow} aria-hidden="true">↗</span>
                </Link>;
            })}
        </div> : <p className={styles.empty}>No temperature markets are available for today or tomorrow.</p>}
    </section>;
}

export function WeatherEventListSkeleton() {
    return <section className={styles.section} aria-label="Loading weather events" aria-busy="true">
        <div className={styles.heading}><div><p className={styles.eyebrow}>Explore</p><h2>Temperature markets · today &amp; tomorrow</h2></div></div>
        <div className={styles.list}>{[0, 1, 2].map((item) => <div className={styles.skeletonCard} key={item}>
            <span className={styles.skeletonImage} /><span className={styles.skeletonText} /><span className={styles.skeletonPrice} />
        </div>)}</div>
    </section>;
}
