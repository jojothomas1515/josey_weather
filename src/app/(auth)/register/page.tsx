import styles from "./Register.module.css";

export default async function RegisterPage() {
    return <main className={styles.main}>
        <div className={styles.form_container}>
            <h1>Register</h1>
            <p>After registering you'd be able to login when account is activated</p>

            <form className={styles.form}>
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
                <label htmlFor="password_confirmation">
                    <span>Confirm Password</span>
                    <input type="password" id={"password_confirmation"} name="password_confirmation"/>
                </label>
                <input type="submit" value="Register"/>
            </form>
        </div>
    </main>
}