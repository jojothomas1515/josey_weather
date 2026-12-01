import {betterAuth} from "better-auth";
import {drizzleAdapter} from "better-auth/adapters/drizzle";
import db from "@/lib/drizzle"
import * as schema from "@/db/schema/auth";

const database = drizzleAdapter(db, {provider: "pg", schema});
const auth = betterAuth({
    database: database,
    emailAndPassword: {enabled: true}
});


export default auth;
