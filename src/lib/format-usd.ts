export function formatUsd(value: number, maximumFractionDigits = 2) {
    const amount = Math.abs(value).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits });
    return `${value < 0 && Number(amount.replaceAll(",", "")) !== 0 ? "−" : ""}$${amount}`;
}
