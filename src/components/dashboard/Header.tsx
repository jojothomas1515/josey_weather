"use client"
import styles from "./Header.module.css";
import {ProfileIcon} from "@/icons/ProfileIcon";


export function Header() {
    return <header className={styles.header}>
        <div className={styles.logo}>
            <h1>JOEY</h1>
        </div>
        <nav className={styles.nav}>

        </nav>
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
                <button>Settings</button>
                <button>Logout
                </button>
            </div>
        </div>
    </header>
}