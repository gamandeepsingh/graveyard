"use client";

import { useState, type FormEvent } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowRight, Coins, FileSpreadsheet, Flame, Scale, ScanSearch, ShieldAlert, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RULES } from "@/lib/constants";

const FEATURES = [
  {
    icon: Scale,
    title: "Real exit value",
    body: "Every position priced at what it would sell for after price impact, using live pool liquidity from CoinGecko.",
  },
  {
    icon: ShieldAlert,
    title: "Risk checks",
    body: "Mint and freeze authority, honeypot flags, holder concentration and trust score for every token you hold.",
  },
  {
    icon: Flame,
    title: "Burn and close",
    body: "Dead tokens are burned and their accounts closed in packed transactions. You get the rent back in SOL.",
  },
  {
    icon: FileSpreadsheet,
    title: "Loss report",
    body: "Cost basis, exit value and locked-in losses per token, in your currency, with transaction links.",
  },
];

export function ScanForm({ onScan, busy, size = "lg" }: { onScan: (wallet: string) => void; busy: boolean; size?: "lg" | "sm" }) {
  const { publicKey } = useWallet();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const w = value.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w)) {
      setError("Enter a valid Solana wallet address.");
      return;
    }
    setError(null);
    onScan(w);
  }

  return (
    <div className="w-full">
      <form onSubmit={submit} className="flex w-full flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <ScanSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste any Solana wallet address"
            aria-label="Solana wallet address"
            aria-invalid={!!error}
            spellCheck={false}
            autoComplete="off"
            className={size === "lg" ? "h-11 pl-9 font-mono text-sm" : "h-9 pl-9 font-mono text-sm"}
          />
        </div>
        <Button type="submit" disabled={busy} className={size === "lg" ? "h-11 px-5" : "h-9"}>
          Scan wallet <ArrowRight data-icon="inline-end" />
        </Button>
        {publicKey && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            className={size === "lg" ? "h-11" : "h-9"}
            onClick={() => onScan(publicKey.toBase58())}
          >
            <Wallet data-icon="inline-start" /> Use connected wallet
          </Button>
        )}
      </form>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}

export function Landing({ onScan, busy }: { onScan: (wallet: string) => void; busy: boolean }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <section className="mx-auto flex max-w-3xl flex-col items-center py-16 text-center sm:py-24">
        <span className="mb-5 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs text-muted-foreground">
          <Coins className="size-3.5 text-primary" /> Solana wallet cleanup, priced by CoinGecko
        </span>
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Find out what your wallet is really worth.
        </h1>
        <p className="mt-5 max-w-2xl text-base text-pretty text-muted-foreground sm:text-lg">
          Wallets show tokens at their last price. Graveyard shows what you could actually sell them for, finds the
          ones that are dead, and cleans them up: sell what still has buyers, burn what doesn&apos;t, and reclaim the
          SOL locked in their accounts.
        </p>
        <div className="mt-8 w-full max-w-2xl">
          <ScanForm onScan={onScan} busy={busy} />
          <p className="mt-3 text-xs text-muted-foreground">
            Scanning is read-only and works for any address. Connect a wallet only when you want to clean up.
          </p>
        </div>
      </section>

      <section className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <div key={f.title} className="bg-card p-5">
            <f.icon className="size-5 text-primary" />
            <h3 className="mt-3 text-sm font-medium">{f.title}</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">{f.body}</p>
          </div>
        ))}
      </section>

      <section className="my-16 grid gap-8 lg:grid-cols-[1fr_2fr]">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">How tokens are classified</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Thresholds are applied to live CoinGecko data. Every figure in a scan links to the API call behind it.
          </p>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Rule title="Dead" tone="dead">
            No price, under ${RULES.deadLiquidityUsd.toLocaleString()} of pool liquidity, or worth less than $
            {RULES.dustUsd} to sell. Offered for burn and close.
          </Rule>
          <Rule title="At risk" tone="dying">
            Over {RULES.highImpactPct}% price impact to exit, under ${RULES.thinLiquidityUsd.toLocaleString()} liquidity, live
            mint or freeze authority, honeypot flag, top 10 holders over {RULES.top10ConcentrationPct}%, or a trust score
            under {RULES.minGtScore}. Offered for sale.
          </Rule>
          <Rule title="Empty" tone="empty">
            Token accounts with a zero balance that still hold about 0.002 SOL of rent each. Offered for closing.
          </Rule>
          <Rule title="Protected" tone="protected">
            SOL, major stablecoins and liquid-staked SOL are never offered for any action. NFTs and frozen accounts are
            skipped.
          </Rule>
        </dl>
      </section>
    </div>
  );
}

function Rule({ title, tone, children }: { title: string; tone: "dead" | "dying" | "empty" | "protected"; children: React.ReactNode }) {
  const dot = {
    dead: "bg-muted-foreground",
    dying: "bg-warning",
    empty: "bg-chart-1",
    protected: "bg-success",
  }[tone];
  return (
    <div className="rounded-lg border p-4">
      <dt className="flex items-center gap-2 font-medium">
        <span className={`size-2 rounded-full ${dot}`} /> {title}
      </dt>
      <dd className="mt-1.5 text-muted-foreground">{children}</dd>
    </div>
  );
}
