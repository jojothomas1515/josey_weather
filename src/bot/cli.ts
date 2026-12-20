import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { closeDatabase } from "@/lib/drizzle";
import { isBotType } from "@/bot/registry";
import { requestBotStart, requestBotStop, setBotMode } from "@/bot/control";
import { runBotWorker } from "@/bot/worker";

function printUsage(): never {
    throw new Error([
        "Usage:",
        "  pnpm bot:worker",
        "  pnpm bot:start -- <botType> <userId> <paper|live>",
        "  pnpm bot:stop -- <botType> <userId>",
    ].join("\n"));
}

async function main() {
    const [command, botType, userId, mode] = process.argv.slice(2);
    if (command === "worker") {
        const controller = new AbortController();
        const stopWorker = () => controller.abort();
        process.once("SIGINT", stopWorker);
        process.once("SIGTERM", stopWorker);
        await runBotWorker(controller.signal);
        return;
    }

    if ((command !== "start" && command !== "stop") || !botType || !userId || !isBotType(botType)) {
        printUsage();
    }

    if (command === "stop") {
        await requestBotStop(userId, botType);
        console.info(`Requested stop for ${botType}.`);
        return;
    }

    if (mode !== "paper" && mode !== "live") printUsage();
    // A bot already in this mode can start as it is. Otherwise it must be fully stopped to switch.
    const started = await requestBotStart(userId, botType, mode)
        || (await setBotMode(userId, botType, mode) && await requestBotStart(userId, botType, mode));
    if (!started) {
        console.error("Stop this bot and wait for the worker to release it before changing its mode.");
        process.exitCode = 1;
        return;
    }
    console.info(`Requested ${mode} start for ${botType}.`);
}

const invokedDirectly = process.argv[1]
    && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
    void main()
        .catch(() => {
            console.error("Bot command failed.");
            process.exitCode = 1;
        })
        .finally(() => closeDatabase().catch(() => undefined));
}
