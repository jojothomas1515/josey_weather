'use client';

import { useState } from "react";
import styles from "./Information.module.css";

export default function InformationDescription({ description }: { description: string }) {
    const [expanded, setExpanded] = useState(false);
    const parts = description.split(/(https?:\/\/\S+)/g);

    return <section className={styles.describe}>
        <h2>Description</h2>
        <p className={`${styles.content} ${expanded ? styles.expanded : ""}`}>
            {parts.map((text, index) => /^https?:\/\//.test(text)
                ? <a className={styles.links} key={index} href={text} target="_blank" rel="noreferrer">{text}</a>
                : <span key={index}>{text}</span>)}
        </p>
        {description.length > 220 && <button className={styles.toggle} type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            Show {expanded ? "less" : "more"}
        </button>}
    </section>;
}
