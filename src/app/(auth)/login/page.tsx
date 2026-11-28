import styles from "./Login.module.css"

export default async function LoginPage() {
    return <main className={styles.main}>
        <div className={styles.form_container}>
            <h1>Login</h1>
            <form action="/login" className={styles.form}>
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
        </div>
    </main>
}