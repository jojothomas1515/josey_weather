import publicClient from "@/services/polymarket";
import styles from "./Information.module.css";
import { Suspense } from "react";
import Image from "next/image";
import { notFound } from "next/navigation";
import Description from "./InformationDescription";
import { MarketTradeButtons } from "./MarketTradeButtons";
import { getCurrentSession } from "@/lib/get-current-session";
import { resolveFeeTerms } from "@/lib/paper-fill";
import { getPolymarketAccountStatus } from "@/lib/polymarket-account";

export function Information({ params }: { params: Promise<{ slug: string }> }) {
    return <Suspense fallback={<InformationSkeleton />}>
        <EventInformation params={params} />
    </Suspense>;
}

async function EventInformation({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const event = await publicClient.getEvent({ slug });
    if (!event) notFound();
    const session = await getCurrentSession();
    const credentialStatus = session?.user.id
        ? await getPolymarketAccountStatus(session.user.id)
        : { hasApiCredentials: false, hasSignerKey: false };

    return <div className={styles.information}>
        <div className={styles.heading}>
            <div className={styles.image}>
                {event.image && <Image src={event.image} alt="" width={100} height={100} />}
            </div>
            <div className={styles.title}>
                <sup className={styles.super}>{event.tags.slice(0, 2).map((tag, index, tags) =>
                    <span key={tag.id}>{tag.label}{index < tags.length - 1 ? ", " : ""}</span>)}</sup>
                <h1>{event.title}</h1>
            </div>
        </div>
        <Description description={event.description ?? ""} />
        <section className={styles.markets} aria-labelledby="market-conditions-heading">
            <h2 id="market-conditions-heading">Market conditions</h2>
            {event.markets.length ? <div className={styles.marketList}>
                {event.markets.map((market) => <article className={styles.market} key={market.id}>
                    <h3>{market.groupItemTitle || market.question}</h3>
                    <MarketTradeButtons
                        eventSlug={slug}
                        marketId={market.id}
                        marketTitle={market.groupItemTitle || market.question || "Market condition"}
                        outcomes={(["yes", "no"] as const).map((name) => ({
                            name,
                            label: market.outcomes[name].label,
                            tokenId: market.outcomes[name].tokenId,
                            price: market.outcomes[name].price,
                        }))}
                        tickSize={market.trading.minimumTickSize ?? null}
                        minimumOrderSize={market.trading.minimumOrderSize == null ? null : Number(market.trading.minimumOrderSize)}
                        feeTerms={resolveFeeTerms(market.trading)}
                        hasApiCredentials={credentialStatus.hasApiCredentials}
                        hasSignerKey={credentialStatus.hasSignerKey}
                    />
                </article>)}
            </div> : <p className={styles.empty}>No market conditions are available.</p>}
        </section>
    </div>;
}

export function InformationSkeleton() {
    return <div className={`${styles.information} ${styles.skeleton}`} aria-label="Loading event information" aria-busy="true">
        <div className={styles.heading}>
            <span className={`${styles.shimmer} ${styles.skeletonImage}`} />
            <div className={styles.skeletonTitle}><span className={styles.shimmer} /><span className={styles.shimmer} /></div>
        </div>
        <div className={styles.skeletonDescription}><span className={styles.shimmer} /><span className={styles.shimmer} /><span className={styles.shimmer} /></div>
        <div className={styles.skeletonMarkets}><span className={`${styles.shimmer} ${styles.skeletonLabel}`} />
            {[0, 1, 2].map((item) => <div className={styles.skeletonMarket} key={item}><span className={styles.shimmer} /><span className={styles.shimmer} /></div>)}
        </div>
    </div>;
}
