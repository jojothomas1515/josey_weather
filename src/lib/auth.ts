import {betterAuth} from "better-auth";
import {drizzleAdapter} from "better-auth/adapters/drizzle";
import db from "@/lib/drizzle"

const database = drizzleAdapter(db, {provider: "pg"});
const auth = betterAuth({
    database: database,
});

export default auth;
