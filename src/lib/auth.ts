import {betterAuth} from "better-auth";
import {nextCookies} from "better-auth/next-js";
import {drizzleAdapter} from "better-auth/adapters/drizzle";
import db from "@/lib/drizzle"
import * as schema from "@/db/schema/auth";

const database = drizzleAdapter(db, {provider: "pg", schema});
const auth = betterAuth({
    database: database,
    emailAndPassword: {enabled: true},
    plugins: [nextCookies()],
});


export default auth;
