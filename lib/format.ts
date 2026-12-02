export interface Currency {
  code: string;
  unit: string;
  perUsd: number;
}

export const USD: Currency = { code: "usd", unit: "$", perUsd: 1 };

export function money(usd: number | null | undefined, cur: Currency = USD, opts: { compact?: boolean } = {}) {
  if (usd == null || !Number.isFinite(usd)) return "—";
  const v = usd * cur.perUsd;
  const abs = Math.abs(v);
  const digits = abs === 0 ? 0 : abs < 0.01 ? 4 : abs < 1 ? 2 : abs < 1000 ? 2 : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: cur.code.toUpperCase(),
      notation: opts.compact && abs >= 100_000 ? "compact" : "standard",
      minimumFractionDigits: opts.compact && abs >= 100_000 ? 1 : digits,
      maximumFractionDigits: opts.compact && abs >= 100_000 ? 1 : digits,
    }).format(v);
  } catch {
    return `${cur.unit}${v.toLocaleString("en-US", { maximumFractionDigits: digits })}`;
  }
}

export function tokenAmount(n: number) {
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return n.toPrecision(3);
}

export const pct = (n: number | null | undefined, digits = 1) => (n == null ? "—" : `${n.toFixed(digits)}%`);

export const sol = (lamports: number) => `${(lamports / 1e9).toFixed(lamports >= 1e8 ? 3 : 4)} SOL`;

export const shortAddr = (a: string, n = 4) => (a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a);

export function timeAgo(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return new Date(iso).toLocaleString();
}
