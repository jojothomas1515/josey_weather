import 'dotenv/config';
import {drizzle} from "drizzle-orm/node-postgres";
import {Pool} from "pg";
import {} from "@/db/schema/auth"

const pool = new Pool({
    connectionString: process.env.DATABASE_URL!,
});
const db = drizzle({client: pool});

export default db;

export async function closeDatabase() {
    await pool.end();
}
