import styles from "./Home.module.css";
import Link from "next/link";
import { Suspense } from "react";
import RedirectAuthenticated from "@/components/auth/RedirectAuthenticated";

export default function Home() {
    return (
        <Suspense fallback={<main className={styles.main} />}>
        <RedirectAuthenticated><main className={styles.main}>
            <div className={styles.con}>
                <h1>Joey</h1>
                <h1>Weather</h1>
                <p>To continue please login</p>
                <div className={styles.action_con}>
                    <Link href={"/login"}>Login</Link>
                    <Link href={"/dashboard"}>Dashboard</Link>
                    <Link href={"/register"}>Signup</Link>

                </div>
            </div>
        </main></RedirectAuthenticated>
        </Suspense>
    );
}
