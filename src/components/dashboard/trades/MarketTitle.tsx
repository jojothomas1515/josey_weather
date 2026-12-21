import Link from "next/link";

/** A market's name, linked to its event page when the event is known. */
export default function MarketTitle({ title, eventSlug }: { title: string; eventSlug: string | null }) {
    return <h3>{eventSlug ? <Link href={`/dashboard/event/${encodeURIComponent(eventSlug)}`}>{title}</Link> : title}</h3>;
}
