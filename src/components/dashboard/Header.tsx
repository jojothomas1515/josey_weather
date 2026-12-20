"use client"
import styles from "./Header.module.css";
import {ProfileIcon} from "@/icons/ProfileIcon";
import Link from "next/link";
import {useActionState} from "react";
import {logout} from "@/actions/auth.actions";


export function Header({name, email, polymarketBalance, balanceStatus}: {
    name: string;
    email: string;
    polymarketBalance: string | null;
    balanceStatus: "ready" | "not-configured" | "signer-required" | "unavailable";
}) {
    const [logoutState, logoutAction, logoutPending] = useActionState(logout, {error: null});

    return <header className={styles.header}>
        <div className={styles.logo}>
            <Link href="/dashboard" aria-label="Joey dashboard home"><h1>JOEY</h1></Link>
        </div>
        <nav className={styles.nav}>
            <Link href="/dashboard/trades">Trades</Link>
        </nav>
        <div className={styles.balance}>
            <span>Polymarket balance</span>
            {polymarketBalance !== null
                ? <strong>${Number(polymarketBalance).toFixed(2)}</strong>
                : <Link href="/dashboard/settings">{balanceStatus === "unavailable" ? "Unavailable · Settings" : "Set up in Settings"}</Link>}
        </div>
        <div className={styles.profile} data-open={"true"}>
            <ProfileIcon className={styles.profile_icon} onClick={
                                                            async (event) => {
                                                                const parent = event.currentTarget.parentElement;
                                                                if (!parent) return;
                                                                if (parent?.getAttribute("data-open-menu") === "closed") {
                                                                    parent.setAttribute("data-open-menu", "open");
                                                                } else {
                                                                    parent.setAttribute("data-open-menu", "closed");
                                                                }
                                                            }
                                                        }/>

            <div className={styles.profile_menu}>
                <div className={styles.profile_details}>
                    <p className={styles.profile_name} title={name}>{name}</p>
                    <p className={styles.profile_email} title={email}>{email}</p>
                </div>
                <Link href="/dashboard/settings">Settings</Link>
                <form action={logoutAction}>
                    <button type="submit" disabled={logoutPending}>{logoutPending ? "Logging out…" : "Logout"}</button>
                    {logoutState.error && <p className={styles.logout_error} role="alert">{logoutState.error}</p>}
                </form>
            </div>
        </div>
    </header>
}
