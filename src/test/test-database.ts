import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { user } from "@/db/schema/auth";
import type { PaperDatabase } from "@/lib/paper-account";

const migrationNames = () => readdirSync("drizzle", { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

async function applyMigrations(client: PGlite, names: string[]) {
    for (const name of names) {
        await client.exec(readFileSync(join("drizzle", name, "migration.sql"), "utf8"));
    }
}

/** An in-memory Postgres with the project's real migrations applied. */
export async function createTestDatabase(options: { beforePaperMode?: (client: PGlite) => Promise<void> } = {}) {
    const client = new PGlite();
    const names = migrationNames();
    const firstPaperMigration = names.findIndex((name) => name.endsWith("_paper_trading"));
    if (firstPaperMigration < 0) throw new Error("The paper trading migration is missing.");
    await applyMigrations(client, names.slice(0, firstPaperMigration));
    await options.beforePaperMode?.(client);
    await applyMigrations(client, names.slice(firstPaperMigration));

    const database = drizzle({ client });
    return {
        client,
        // PGlite and node-postgres share Drizzle's query API but not its result type.
        database: database as unknown as PaperDatabase,
        addUser: async (id: string) => {
            await database.insert(user).values({ id, name: id, email: `${id}@example.com` });
        },
    };
}
