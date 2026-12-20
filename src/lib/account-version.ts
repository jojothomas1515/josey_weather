import "server-only";

import { eq, sql } from "drizzle-orm";
import { user } from "@/db/schema/auth";
import type { PaperDatabase } from "@/lib/paper-account";

/**
 * A short fingerprint of what the dashboard shows from our database: bot status, take-profit targets and
 * the paper account. It changes when any of them does. Bot heartbeats are left out because they always change.
 */
export async function getAccountVersion(database: PaperDatabase, userId: string): Promise<string> {
    const [row] = await database.select({
        version: sql<string>`md5(concat_ws('|',
            (select string_agg(concat_ws(',', b.bot_type, b.desired_state, b.mode, coalesce(b.lease_expires_at > now(), false), b.last_error), ';' order by b.bot_type)
                from bot_runtime b where b.user_id = ${userId}),
            (select concat_ws(',', 'live', count(*), max(t.updated_at)) from tracked_trades t where t.user_id = ${userId}),
            (select concat_ws(',', 'cash', a.cash_balance, a.updated_at) from paper_accounts a where a.user_id = ${userId}),
            (select concat_ws(',', 'orders', count(*)) from paper_orders o where o.user_id = ${userId}),
            (select concat_ws(',', 'targets', count(*), count(*) filter (where p.status = 'closed')) from paper_tracked_trades p where p.user_id = ${userId})
        ))`,
    }).from(user).where(eq(user.id, userId));
    if (!row) throw new Error("This user no longer exists.");
    return row.version;
}
