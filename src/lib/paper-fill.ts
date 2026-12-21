/**
 * Simulates Polymarket market orders, including taker fees, with integer arithmetic.
 * Shares and USDC are held in millionths, prices in ten-thousandths of a dollar.
 * This module is pure: it is shared by the browser, server actions and the paper bot.
 */
const MICRO_DECIMALS = 6;
const PRICE_DECIMALS = 4;
const RATE_DECIMALS = 8;
const PRICE_SCALE = BigInt(10_000);
const RATE_SCALE = BigInt(100_000_000);
const AVERAGE_PRICE_SCALE = BigInt(100_000_000);
/** Fees are charged in steps of 0.00001 USDC. */
const FEE_STEP = BigInt(10);
const FRACTION_SCALE = BigInt(1_000_000_000_000);
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);

export type FeeTerms = { rate: string; exponent: number };
export type BookLevel = { price: string; size: string };

export type SimulatedFill = {
    shares: bigint;
    /** Trade value before fees. */
    value: bigint;
    fee: bigint;
};

/** Parses a non-negative decimal into integer units, dropping digits beyond `decimals`. */
export function parseUnits(value: string | number, decimals: number): bigint | null {
    const match = /^(\d+)(?:\.(\d*))?$/.exec(String(value).trim());
    if (!match) return null;
    return BigInt(match[1] + (match[2] ?? "").slice(0, decimals).padEnd(decimals, "0"));
}

export function formatUnits(units: bigint, decimals: number): string {
    const negative = units < ZERO;
    const digits = (negative ? -units : units).toString().padStart(decimals + 1, "0");
    const whole = digits.slice(0, -decimals);
    const fraction = digits.slice(-decimals).replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

export const toMicro = (value: string | number) => parseUnits(value, MICRO_DECIMALS);
export const fromMicro = (units: bigint) => formatUnits(units, MICRO_DECIMALS);

/** Average price per share, to eight decimals. */
export function averagePrice(fill: Pick<SimulatedFill, "shares" | "value">): string {
    return fill.shares > ZERO ? formatUnits(fill.value * AVERAGE_PRICE_SCALE / fill.shares, 8) : "0";
}

/**
 * Reads a market's fee terms. Returns null when they are unknown, so callers refuse the fill
 * instead of treating a market with missing data as free.
 */
export function resolveFeeTerms(trading: {
    feesEnabled?: boolean | null;
    feeSchedule?: { rate: string; exponent: number } | null;
}): FeeTerms | null {
    if (trading.feesEnabled === false) return { rate: "0", exponent: 1 };
    const schedule = trading.feeSchedule;
    if (trading.feesEnabled !== true || !schedule) return null;
    if (parseUnits(schedule.rate, RATE_DECIMALS) === null) return null;
    if (!Number.isFinite(schedule.exponent) || schedule.exponent < 0) return null;
    return { rate: String(schedule.rate), exponent: schedule.exponent };
}

/** fee = shares × rate × (price × (1 − price)) ^ exponent, rounded to 0.00001 USDC. */
export function calculateTakerFee(shares: bigint, price: bigint, terms: FeeTerms): bigint {
    const rate = parseUnits(terms.rate, RATE_DECIMALS);
    if (rate === null) throw new Error("Invalid fee rate.");
    if (rate === ZERO || shares <= ZERO || price <= ZERO || price >= PRICE_SCALE) return ZERO;

    let numerator = shares * rate;
    let denominator = RATE_SCALE;
    if (Number.isInteger(terms.exponent)) {
        for (let index = 0; index < terms.exponent; index += 1) {
            numerator *= price * (PRICE_SCALE - price);
            denominator *= PRICE_SCALE * PRICE_SCALE;
        }
    } else {
        const probability = Number(price) / Number(PRICE_SCALE);
        const weight = (probability * (1 - probability)) ** terms.exponent;
        numerator *= BigInt(Math.round(weight * Number(FRACTION_SCALE)));
        denominator *= FRACTION_SCALE;
    }

    const step = denominator * FEE_STEP;
    return (numerator * TWO + step) / (step * TWO) * FEE_STEP;
}

type ParsedLevel = { price: bigint; size: bigint };

function parseLevels(levels: readonly BookLevel[]): ParsedLevel[] {
    return levels.flatMap((level) => {
        const price = parseUnits(level.price, PRICE_DECIMALS);
        const size = toMicro(level.size);
        return price && size && price < PRICE_SCALE ? [{ price, size }] : [];
    });
}

const byPrice = (a: ParsedLevel, b: ParsedLevel) => a.price < b.price ? -1 : a.price > b.price ? 1 : 0;

function divideUp(numerator: bigint, denominator: bigint): bigint {
    return (numerator + denominator - ONE) / denominator;
}

/** Spends exactly `usd` across the asks, cheapest first. Returns null if the order cannot fill completely. */
export function simulateBuy(input: {
    asks: readonly BookLevel[];
    usd: bigint;
    fees: FeeTerms;
}): SimulatedFill | null {
    const asks = parseLevels(input.asks).sort(byPrice);
    if (!asks.length || input.usd <= ZERO) return null;
    // The live flow caps orders under $1 at one cent above the quoted price.
    const maxPrice = input.usd < BigInt(1_000_000) ? asks[0].price + BigInt(100) : PRICE_SCALE;

    const fill: SimulatedFill = { shares: ZERO, value: ZERO, fee: ZERO };
    let remaining = input.usd;
    for (const level of asks) {
        if (level.price > maxPrice) break;
        const levelValue = divideUp(level.size * level.price, PRICE_SCALE);
        const partial = levelValue > remaining;
        const shares = partial ? remaining * PRICE_SCALE / level.price : level.size;
        const value = partial ? remaining : levelValue;
        fill.shares += shares;
        fill.value += value;
        fill.fee += calculateTakerFee(shares, level.price, input.fees);
        remaining -= value;
        if (remaining === ZERO) return fill.shares > ZERO ? fill : null;
    }
    return null;
}

/** The USD amount that buys `shares` at the best ask, matching how the live flow converts shares. */
export function sharesToUsd(asks: readonly BookLevel[], shares: bigint): bigint | null {
    const best = parseLevels(asks).sort(byPrice)[0];
    return best ? divideUp(shares * best.price, PRICE_SCALE) : null;
}

/** Sells all `shares` into the bids, highest first, never below `minimumPrice`. Returns null if it cannot fill. */
export function simulateSell(input: {
    bids: readonly BookLevel[];
    shares: bigint;
    minimumPrice: number;
    fees: FeeTerms;
}): SimulatedFill | null {
    if (input.shares <= ZERO || !Number.isFinite(input.minimumPrice)) return null;
    // Round up so a target between two prices is never sold below. The offset removes floating-point noise.
    const minimumPrice = BigInt(Math.ceil(input.minimumPrice * Number(PRICE_SCALE) - 1e-6));
    const fill: SimulatedFill = { shares: ZERO, value: ZERO, fee: ZERO };
    let remaining = input.shares;
    for (const level of parseLevels(input.bids).sort((a, b) => byPrice(b, a))) {
        if (level.price < minimumPrice) break;
        const shares = level.size < remaining ? level.size : remaining;
        fill.shares += shares;
        fill.value += shares * level.price / PRICE_SCALE;
        fill.fee += calculateTakerFee(shares, level.price, input.fees);
        remaining -= shares;
        if (remaining === ZERO) return fill;
    }
    return null;
}

/** Sells all `shares` at one price, however many buyers there are. Returns null for a price outside 0 to 1. */
export function fillAtPrice(input: { shares: bigint; price: number; fees: FeeTerms }): SimulatedFill | null {
    if (input.shares <= ZERO || !Number.isFinite(input.price) || input.price <= 0 || input.price >= 1) return null;
    // Midpoints can fall between two ticks, so the value keeps more decimals than the fee's price.
    const price = toMicro(input.price.toFixed(MICRO_DECIMALS));
    const feePrice = BigInt(Math.round(input.price * Number(PRICE_SCALE)));
    if (!price) return null;
    return {
        shares: input.shares,
        value: input.shares * price / BigInt(1_000_000),
        fee: calculateTakerFee(input.shares, feePrice, input.fees),
    };
}

/** The highest bid in dollars, or null for an empty book. */
export function bestBid(bids: readonly BookLevel[]): number | null {
    const levels = parseLevels(bids).sort(byPrice);
    return levels.length ? Number(levels[levels.length - 1].price) / Number(PRICE_SCALE) : null;
}
