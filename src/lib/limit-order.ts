/** Prices are handled as whole ten-thousandths of a dollar, the finest Polymarket tick. */
const PRICE_UNITS_PER_DOLLAR = 10_000;
const PRICE_UNITS_PER_CENT = 100;
const SHARE_UNITS = 100;
const MICRO_USD = 1_000_000;
const FLOAT_TOLERANCE = 1e-6;

export type LimitOrderInput = {
    limitPriceCents: number;
    amountMode: "usd" | "shares";
    amount: number;
    tickSize: number | null;
    minimumOrderSize: number | null;
};

export type LimitOrderQuote =
    | { ok: true; price: number; shares: number; cost: number }
    | { ok: false; message: string };

function tickSizeToUnits(tickSize: number | null): number | null {
    if (tickSize === null || !Number.isFinite(tickSize)) return null;
    const units = Math.round(tickSize * PRICE_UNITS_PER_DOLLAR);
    return units > 0 && units < PRICE_UNITS_PER_DOLLAR / 2 ? units : null;
}

function floorToUnits(value: number, unitsPerOne: number): number {
    return Math.floor(value * unitsPerOne + FLOAT_TOLERANCE);
}

function formatCents(priceUnits: number): string {
    return `${priceUnits / PRICE_UNITS_PER_CENT}¢`;
}

export type PriceCheck =
    | { ok: true; priceUnits: number; price: number }
    | { ok: false; message: string };

/** Checks that a price in cents is one this market accepts. `name` is used in the message, such as "limit price". */
export function checkPriceCents(priceCents: number, tickSize: number | null, name: string): PriceCheck {
    const tickUnits = tickSizeToUnits(tickSize);
    if (tickUnits === null) return { ok: false, message: "This market's price steps are unavailable right now." };

    const exactPriceUnits = priceCents * PRICE_UNITS_PER_CENT;
    const priceUnits = Math.round(exactPriceUnits);
    const maxPriceUnits = PRICE_UNITS_PER_DOLLAR - tickUnits;
    if (!Number.isFinite(exactPriceUnits) || exactPriceUnits < tickUnits - FLOAT_TOLERANCE || exactPriceUnits > maxPriceUnits + FLOAT_TOLERANCE) {
        return { ok: false, message: `Enter a ${name} between ${formatCents(tickUnits)} and ${formatCents(maxPriceUnits)}.` };
    }
    if (Math.abs(exactPriceUnits - priceUnits) > FLOAT_TOLERANCE || priceUnits % tickUnits !== 0) {
        return { ok: false, message: `The ${name} must be in steps of ${formatCents(tickUnits)}.` };
    }
    return { ok: true, priceUnits, price: priceUnits / PRICE_UNITS_PER_DOLLAR };
}

/** The lowest price this market accepts that is not below `price`. Null if there is none or the step is unknown. */
export function roundUpToPriceStep(price: number, tickSize: number | null): number | null {
    const tickUnits = tickSizeToUnits(tickSize);
    if (tickUnits === null || !Number.isFinite(price) || price <= 0) return null;
    const priceUnits = Math.ceil(price * PRICE_UNITS_PER_DOLLAR / tickUnits - FLOAT_TOLERANCE) * tickUnits;
    return priceUnits <= PRICE_UNITS_PER_DOLLAR - tickUnits ? priceUnits / PRICE_UNITS_PER_DOLLAR : null;
}

/** Validates a limit buy against the market's rules and works out its exact size and maximum cost. */
export function quoteLimitOrder(input: LimitOrderInput): LimitOrderQuote {
    if (tickSizeToUnits(input.tickSize) === null) {
        return { ok: false, message: "Limit orders are unavailable for this market right now." };
    }
    const checked = checkPriceCents(input.limitPriceCents, input.tickSize, "limit price");
    if (!checked.ok) return checked;
    const { priceUnits } = checked;

    if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return { ok: false, message: "Enter an amount greater than zero." };
    }
    // One hundredth of a share at one price unit costs exactly one micro-dollar.
    const shareUnits = input.amountMode === "shares"
        ? floorToUnits(input.amount, SHARE_UNITS)
        : Math.floor(floorToUnits(input.amount, MICRO_USD) / priceUnits);
    if (!Number.isSafeInteger(shareUnits * priceUnits)) return { ok: false, message: "This order amount is too large." };

    const shares = shareUnits / SHARE_UNITS;
    if (shares <= 0) return { ok: false, message: "This amount is too small to buy any shares at that price." };
    if (input.minimumOrderSize !== null && shares < input.minimumOrderSize) {
        return { ok: false, message: `This market needs at least ${input.minimumOrderSize} shares per limit order.` };
    }

    return {
        ok: true,
        price: priceUnits / PRICE_UNITS_PER_DOLLAR,
        shares,
        cost: shareUnits * priceUnits / MICRO_USD,
    };
}

/** Suggests a starting limit price in cents: the current price, moved down to a valid tick. */
export function suggestLimitPriceCents(price: number, tickSize: number | null): string {
    const tickUnits = tickSizeToUnits(tickSize);
    if (tickUnits === null || !Number.isFinite(price) || price <= 0) return "";
    const units = Math.floor(floorToUnits(price, PRICE_UNITS_PER_DOLLAR) / tickUnits) * tickUnits;
    const clamped = Math.min(PRICE_UNITS_PER_DOLLAR - tickUnits, Math.max(tickUnits, units));
    return String(clamped / PRICE_UNITS_PER_CENT);
}
