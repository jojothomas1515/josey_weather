"use client"
import styles from "./SearchBar.module.css"
import {SearchIcon} from "@/icons/SearchIcon";
import {useCallback, useEffect, useRef, useState} from "react";
import publicClient from "@/services/polymarket"
import {Event} from "@polymarket/client"
import Image from "next/image"
import Link from "next/link";


export function SearchBar({className, initialQuery = "temperature"}: { className?: string; initialQuery?: string }) {

    const [searchItems, setSearchItems] = useState<Event[]>([])
    const [open, setOpen] = useState<boolean>(false)
    const [query, setQuery] = useState(initialQuery)
    const searchRef = useRef<HTMLDivElement>(null);
    const searchRequestId = useRef(0);

    const updateSearchItems = useCallback(async (search: string) => {
        const requestId = ++searchRequestId.current;
        const page = publicClient.searchMarket(search);
        const data = await page.firstPage();
        if (requestId === searchRequestId.current) setSearchItems(data.items.events);
    }, []);

    useEffect(() => {
        if (initialQuery.trim()) void updateSearchItems(initialQuery);
    }, [initialQuery, updateSearchItems]);

    function handleClick(e: PointerEvent) {
        if (searchRef.current) {
            if (!searchRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        }
    }

    useEffect(() => {
        document.addEventListener("click", handleClick);

        return (() => {
            document.removeEventListener("click", handleClick)
        })
    }, [])

    return <div className={`${styles.search_bar} ${className}`} ref={searchRef} onFocus={() => setOpen(true)}>
        <div className={styles.search_container}>
            <input type="text" value={query} onChange={(event) => {
                const value = event.target.value;
                setQuery(value);
                if (!value.trim()) {
                    searchRequestId.current += 1;
                    setSearchItems([]);
                    setOpen(false);
                    return;
                }
                setOpen(true);
                void updateSearchItems(value);
            }}/>
            <SearchIcon className={styles.search_icon}/>
        </div>

        {
            open &&
            searchItems.length > 0 &&
            <div className={styles.result}>
                {searchItems.map((event) => {
                    const market = event.markets.sort((a, b) => Number(b.outcomes.yes.price) - Number(a.outcomes.yes.price))[0]
                    return <Link href={`dashboard/event/${event.slug}`} key={event.id} className={styles.event_item}>
                        <div className={styles.event_item_image_con}>
                            <Image src={event.image as string} alt={event.slug as string} width={50} height={50}/>
                        </div>
                        <div className={styles.event_item_details_con}>
                            <h5>{event.title}</h5>
                            <div className={styles.sub}>
                                <span>{(Number(market.outcomes.yes.price) * 100).toFixed(2)}%</span>
                                <span className={"dull"}>{market.groupItemTitle}</span>
                            </div>
                        </div>

                    </Link>
                })}
            </div>
        }
    </div>
}

export function SearchBarSkeleton() {
    return <div className={styles.search_bar} aria-label="Loading Explore search" aria-busy="true">
        <div className={styles.search_container}><span className={styles.searchPlaceholder}>Loading Explore search…</span></div>
    </div>;
}
