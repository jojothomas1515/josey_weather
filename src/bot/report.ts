export function report(level: "info" | "warn" | "error", message: string, tradeId?: string) {
    const details = tradeId ? { tradeId } : undefined;
    if (details) console[level](message, details);
    else console[level](message);
}
