'use client';

import { useActionState, useEffect, useEffectEvent, useRef, useState } from "react";
import { exitLivePosition, type ExitLivePositionActionState } from "@/actions/polymarket.actions";
import { priceToSellAll, sellableShares, sharesWantedAt } from "@/lib/exit-price";
import { formatUsd } from "@/lib/format-usd";
import { checkPriceCents } from "@/lib/limit-order";
import { bestBid, type BookLevel } from "@/lib/paper-fill";
import publicClient from "@/services/polymarket";
import styles from "@/app/dashboard/trades/Trades.module.css";

const BOOK_REFRESH_MS = 2_000;
const initialState: ExitLivePositionActionState = { status: "idle", message: "" };

type Book = { bids: BookLevel[]; tickSize: number };
type ExitProps = { assetId: string; label: string; held: number; onSold: (message: string) => void };

const toCents = (price: number) => Number((price * 100).toFixed(2));
const formatShares = (shares: number) => shares.toLocaleString("en", { maximumFractionDigits: 2 });

/** Keeps the buy offers current while the window is open. Null until they load, or when they cannot be read. */
function useBook(assetId: string): { book: Book | null; failed: boolean } {
    const [state, setState] = useState<{ book: Book | null; failed: boolean }>({ book: null, failed: false });

    useEffect(() => {
        let active = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        async function load() {
            const next = await publicClient.getOrderBook(assetId).then(
                ({ bids, tickSize }) => ({ book: { bids, tickSize: Number(tickSize) }, failed: false }),
                () => ({ book: null, failed: true }),
            );
            if (!active) return;
            setState(next);
            timer = setTimeout(() => void load(), BOOK_REFRESH_MS);
        }
        void load();
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [assetId]);

    return state;
}

function ExitWindow({ assetId, label, held, onSold, onClose }: ExitProps & { onClose: () => void }) {
    const { book, failed } = useBook(assetId);
    const [customCents, setCustomCents] = useState("");
    const [state, action, pending] = useActionState(
        async (previousState: ExitLivePositionActionState, formData: FormData) => {
            const result = await exitLivePosition(previousState, formData);
            if (result.status === "success") {
                onSold(result.message);
                onClose();
            }
            return result;
        },
        initialState,
    );
    const dialog = useRef<HTMLElement>(null);
    const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
        if (event.key === "Escape" && !pending) onClose();
    });

    useEffect(() => {
        // Focus the window rather than a button, so pressing Enter twice cannot sell.
        dialog.current?.focus();
        const onKeyDown = (event: KeyboardEvent) => closeOnEscape(event);
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const shares = sellableShares(held);
    const best = book ? bestBid(book.bids) : null;
    const sellAllPrice = book ? priceToSellAll(book.bids, shares) : null;
    const custom = book && customCents ? checkPriceCents(Number(customCents), book.tickSize, "minimum price") : null;
    const locked = pending || state.status === "uncertain";

    const describe = (minimum: number) => {
        const wanted = sharesWantedAt(book?.bids ?? [], minimum);
        if (wanted >= shares) return <>Buyers want all {formatShares(shares)} shares at this price or better. You would get at least {formatUsd(shares * minimum)} before fees.</>;
        return <>
            Buyers want only {formatShares(wanted)} of your {formatShares(shares)} shares at this price or better, so nothing would sell right now.{" "}
            {sellAllPrice === null
                ? "There are not enough buyers for all your shares at any price."
                : <button type="button" disabled={locked} onClick={() => setCustomCents(String(toCents(sellAllPrice)))}>Use {toCents(sellAllPrice)}¢ to sell them all</button>}
        </>;
    };

    return <div className={styles.modalBackdrop} onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
    }}>
        <section ref={dialog} tabIndex={-1} className={styles.trackModal} role="dialog" aria-modal="true" aria-labelledby="exit-title">
            <div className={styles.modalHeading}>
                <div><p className={styles.modalEyebrow}>Sells real shares</p><h2 id="exit-title">Exit {label}</h2></div>
                <button className={styles.modalClose} type="button" onClick={onClose} disabled={pending} aria-label="Close dialog">×</button>
            </div>
            <dl className={styles.exitFacts}>
                <div><dt>Shares to sell</dt><dd>{formatShares(shares)}</dd></div>
                <div><dt>Best price now</dt><dd>{best !== null ? `${toCents(best)}¢` : failed ? "Unavailable" : book ? "No buyers" : "Loading…"}</dd></div>
            </dl>

            <form action={action} className={styles.exitChoice}>
                <input type="hidden" name="assetId" value={assetId} />
                <input type="hidden" name="minPriceCents" value={best === null ? "" : toCents(best)} />
                <button type="submit" className={styles.trackButton} disabled={locked || best === null}>
                    {pending ? "Selling…" : best === null ? "Exit now" : `Exit now at ${toCents(best)}¢ or better`}
                </button>
                {best !== null && <p className={styles.exitHint}>{describe(best)}</p>}
            </form>

            <form action={action} className={styles.exitChoice}>
                <input type="hidden" name="assetId" value={assetId} />
                <label>Minimum price (¢)
                    <input
                        name="minPriceCents"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        max="100"
                        required
                        value={customCents}
                        onChange={(event) => setCustomCents(event.target.value)}
                        disabled={locked}
                    />
                </label>
                {custom && <p className={custom.ok ? styles.exitHint : styles.errorText}>{custom.ok ? describe(custom.price) : custom.message}</p>}
                <button type="submit" className={styles.secondaryButton} disabled={locked || !custom?.ok}>
                    {pending ? "Selling…" : custom?.ok ? `Exit at ${toCents(custom.price)}¢ or better` : "Exit at this minimum"}
                </button>
            </form>

            <p className={styles.modalDescription}>All your shares sell at once, or none do. If they sell, any take-profit targets on this position end.</p>
            {state.message && state.status !== "success" && <p className={styles.errorText} role="alert">{state.message}</p>}
        </section>
    </div>;
}

/** Opens a window to sell a whole real position at the best current price or a chosen minimum. */
export default function ExitLivePosition(props: ExitProps) {
    const [open, setOpen] = useState(false);
    const opener = useRef<HTMLButtonElement>(null);

    return <div className={styles.trackControl}>
        <button ref={opener} type="button" className={styles.trackButton} onClick={() => setOpen(true)} aria-label={`Exit ${props.label}`}>Exit</button>
        {open && <ExitWindow {...props} onClose={() => {
            setOpen(false);
            opener.current?.focus();
        }} />}
    </div>;
}
