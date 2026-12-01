"use client";
import styles from "./Login.module.css"
import Link from "next/link";
import {loginUser} from "@/actions/auth.actions";
import {useActionState} from "react";


const initialState: { error: string | null } = {
    error: null,
}
export default function LoginPage() {

    const [state, formAction, pending] = useActionState(loginUser, initialState)

    return <main className={styles.main}>
        <div className={styles.form_container}>
            <h1>Login</h1>
            <form action={formAction} className={styles.form}>
                <label htmlFor="email">
                    <span>Email</span>
                    <input id={"email"} type="email" name={"email"}/>
                </label>
                <label htmlFor="password">
                    <span>Password</span>
                    <input id={"password"} type="password" name={"password"}/>
                </label>
                <input type="submit" value="Login"/>
            </form>
            {state?.error && (
                <p className={styles.error}>
                    {state?.error}
                </p>
            )}
            <p className={styles.link_out}><span>Don&apos; have an account?</span><Link href={"register"}>Signup</Link>
            </p>
        </div>
    </main>
}
