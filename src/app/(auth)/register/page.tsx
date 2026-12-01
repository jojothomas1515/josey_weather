"use client"

import styles from "./Register.module.css";
import Link from "next/link";
import {signupUser} from "@/actions/auth.actions";
import {useActionState} from "react";

const initialState: { error: null | string } = {
    error: null,
}

export default function RegisterPage() {

    const [state, formAction, pending] = useActionState(signupUser, initialState);
    return <main className={styles.main}>
        <div className={styles.form_container}>
            <h1>Register</h1>
            <p>After registering you'd be able to login when account is activated</p>

            <form className={styles.form} action={formAction}>
                <label htmlFor={"name"}>
                    <span>Name</span>
                    <input type="text" id={"name"} name="name"/>
                </label>
                <label htmlFor="email">
                    <span>Email</span>
                    <input type="email" id={"email"} name="email"/>
                </label>
                <label htmlFor="password">
                    <span>Password</span>
                    <input type="password" id={"password"} name="password"/>
                </label>
                <label htmlFor="confirmPassword">
                    <span>Confirm Password</span>
                    <input type="password" id={"confirmPassword"} name="confirmPassword"/>
                </label>
                <input type="submit" value="Register"/>
            </form>
            {state.error && (
                <p className={styles.error}>
                    {state.error}
                </p>
            )}
            <p className={styles.link_out}><span>Already have an account?</span><Link href={"login"}>Login</Link></p>
        </div>
    </main>
}