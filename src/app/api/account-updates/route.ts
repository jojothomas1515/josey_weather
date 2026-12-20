import type { NextRequest } from "next/server";
import auth from "@/lib/auth";
import { accountUpdates } from "@/lib/account-updates";
import { AccountUpdatesModeSchema } from "@/validators/account-updates.validator";

const KEEP_ALIVE_MS = 25_000;
const SESSION_CHECK_MS = 60_000;

// Next.js waits for open responses before it exits, so a page left open would hold up every restart.
const openStreams = new Set<() => void>();
const endOpenStreams = () => openStreams.forEach((end) => end());
process.once("SIGTERM", endOpenStreams);
process.once("SIGINT", endOpenStreams);

/** Tells an open page when to reload its data. It never sends account data itself. */
export async function GET(request: NextRequest) {
    const mode = AccountUpdatesModeSchema.safeParse(request.nextUrl.searchParams.get("mode"));
    if (!mode.success) return new Response("Choose paper or live.", { status: 400 });

    // Watching for updates is not activity, so it does not extend the session.
    const readSession = () => auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } });
    const userId = (await readSession())?.user.id;
    if (!userId) return new Response("Sign in again.", { status: 401 });

    const encoder = new TextEncoder();
    let stop = () => {};
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            let stopped = false;
            const send = (text: string) => {
                if (!stopped) controller.enqueue(encoder.encode(text));
            };
            const unwatch = accountUpdates.watch(userId, mode.data, (update) => {
                send(`event: ${update.type}\ndata: ${update.type === "version" ? update.version : ""}\n\n`);
            });
            const keepAlive = setInterval(() => send(": keep-alive\n\n"), KEEP_ALIVE_MS);
            const sessionCheck = setInterval(() => {
                readSession().then((session) => {
                    if (session?.user.id !== userId) end();
                }, () => undefined);
            }, SESSION_CHECK_MS);

            stop = () => {
                if (stopped) return;
                stopped = true;
                openStreams.delete(end);
                unwatch();
                clearInterval(keepAlive);
                clearInterval(sessionCheck);
                request.signal.removeEventListener("abort", end);
            };
            function end() {
                if (stopped) return;
                stop();
                controller.close();
            }
            openStreams.add(end);
            request.signal.addEventListener("abort", end);
            if (request.signal.aborted) end();
            send(": connected\n\n");
        },
        cancel: () => stop(),
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            // no-transform and X-Accel-Buffering keep compression and nginx from holding messages back.
            "Cache-Control": "no-store, no-transform",
            "X-Accel-Buffering": "no",
        },
    });
}
