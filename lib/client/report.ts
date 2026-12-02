import type { Currency } from "@/lib/format";
import type { ScanResult } from "@/lib/types";
import type { ActionRecord } from "./state";

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const fx = (usd: number | null | undefined, cur: Currency) =>
  usd == null || !Number.isFinite(usd) ? "" : (usd * cur.perUsd).toFixed(2);

/**
 * Per-token loss report. Figures are converted from USD at the CoinGecko rate in the header,
 * and every row lists the API calls its numbers came from.
 */
export function buildCsv(scan: ScanResult, cur: Currency, done: Map<string, ActionRecord>, fxFetchedAt: string | null) {
  const C = cur.code.toUpperCase();
  const lines: string[] = [];
  const meta = [
    ["Graveyard loss report"],
    ["Wallet", scan.wallet],
    ["Scanned at (UTC)", scan.scannedAt],
    ["Currency", C],
    ["USD to " + C, cur.perUsd.toString()],
    ["FX source", `CoinGecko /exchange_rates${fxFetchedAt ? ` at ${fxFetchedAt}` : ""}`],
    ["Market, liquidity, security and PnL data", "CoinGecko API (onchain wallet balances, wallet PnL, token info)"],
    ["Note", "Estimates for information only. Not tax advice. Loss rules differ by country."],
    [],
  ];
  for (const m of meta) lines.push(m.map(esc).join(","));

  const header = [
    "Symbol",
    "Name",
    "Mint",
    "Status",
    "Balance",
    `Price (${C})`,
    `Paper value (${C})`,
    `Exit value (${C})`,
    "Exit price impact %",
    `Liquidity (${C})`,
    `Average buy price (${C})`,
    `Cost basis still held (${C})`,
    `Realized PnL (${C})`,
    `Harvestable loss (${C})`,
    "Rent reclaimable (SOL)",
    "Reasons",
    "Action taken",
    "Action result",
    `Proceeds (${C})`,
    "Transaction",
    "Sources",
  ];
  lines.push(header.map(esc).join(","));

  for (const h of scan.holdings) {
    const rec = done.get(h.mint);
    const sources = Object.entries(h.sources)
      .map(([k, s]) => `${k}: ${s!.provider} ${s!.endpoint}`)
      .join(" | ");
    lines.push(
      [
        h.symbol,
        h.name,
        h.mint.startsWith("native:") ? "native SOL" : h.mint,
        h.status,
        h.balance,
        fx(h.priceUsd, cur),
        fx(h.paperValueUsd, cur),
        fx(h.exitValueUsd, cur),
        h.exitImpactPct?.toFixed(2) ?? "",
        fx(h.liquidityUsd, cur),
        fx(h.pnl?.avgBuyUsd, cur),
        fx(h.pnl?.remainingCostUsd, cur),
        fx(h.pnl?.realizedUsd, cur),
        fx(h.harvestableLossUsd || null, cur),
        h.rentLamports ? (h.rentLamports / 1e9).toFixed(9) : "",
        h.reasons.join(" "),
        rec?.action ?? "",
        rec ? (rec.ok ? "confirmed" : `failed: ${rec.error}`) : "",
        fx(rec?.proceedsUsd, cur),
        rec?.signature ? `https://solscan.io/tx/${rec.signature}` : "",
        sources,
      ]
        .map(esc)
        .join(","),
    );
  }

  const t = scan.totals;
  lines.push("");
  lines.push(["Totals", "", "", "", "", "", fx(t.paperValueUsd, cur), fx(t.exitValueUsd, cur), "", "", "", "", "", fx(t.harvestableLossUsd, cur), t.reclaimableSol.toFixed(9)].map(esc).join(","));
  return lines.join("\n");
}

export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
