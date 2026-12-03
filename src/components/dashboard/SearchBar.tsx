"use client"
import styles from "./SearchBar.module.css"
import {SearchIcon} from "@/icons/SearchIcon";
import {useEffect, useRef, useState} from "react";
import publicClient from "@/services/polymarket"
import {Event} from "@polymarket/client"
import Image from "next/image"
import Link from "next/link";


export function SearchBar({className}: { className?: string }) {

    const [searchItems, setSearchItems] = useState<Event[]>([])
    const [open, setOpen] = useState<boolean>(false)
    const searchRef = useRef<HTMLDivElement>(null);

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
    })

    return <div className={`${styles.search_bar} ${className}`} ref={searchRef} onFocus={() => setOpen(true)}>
        <div className={styles.search_container}>
            <input type="text" onChange={async (event) => {
                if (!open) setOpen(true);
                if (event.target.value === "") {
                    setSearchItems([]);
                    setOpen(false);
                    return;
                }

                const page = publicClient.searchMarket(event.target.value);
                const data = await page.firstPage();
                setSearchItems(data.items.events)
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