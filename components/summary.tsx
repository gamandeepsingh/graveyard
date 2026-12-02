"use client";

import { ArrowDownRight, Coins, Receipt, Wallet } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { money, sol, type Currency } from "@/lib/format";
import type { ScanResult } from "@/lib/types";

export function Summary({ scan, currency }: { scan: ScanResult; currency: Currency }) {
  const t = scan.totals;
  const gapPct = t.paperValueUsd > 0 ? (t.gapUsd / t.paperValueUsd) * 100 : 0;
  const rentUsd = scan.solPriceUsd != null ? t.reclaimableSol * scan.solPriceUsd : null;
  const closable = scan.holdings.filter((h) => h.rentLamports > 0).reduce((n, h) => n + h.accounts.length, 0);

  const items = [
    {
      icon: Wallet,
      label: "Paper value",
      value: money(t.paperValueUsd, currency),
      sub: "What wallets and trackers show",
      hint: "Sum of balance x last price for every token, from CoinGecko's wallet balances endpoint.",
    },
    {
      icon: ArrowDownRight,
      label: "Real exit value",
      value: money(t.exitValueUsd, currency),
      sub: t.gapUsd > 0 ? `${money(t.gapUsd, currency)} (${gapPct.toFixed(1)}%) lost to thin liquidity` : "No liquidity gap",
      hint: "What selling every position would return after price impact, estimated from each token's pool liquidity on CoinGecko. Dead tokens count as zero.",
      accent: t.gapUsd > 0,
    },
    {
      icon: Receipt,
      label: "Harvestable losses",
      value: money(t.harvestableLossUsd, currency),
      sub: `Across ${t.counts.dead + t.counts.dying} dead and at-risk tokens`,
      hint: "Cost basis of tokens still held (average buy price from CoinGecko wallet PnL) minus what exiting would return. Only tokens the wallet bought carry a cost.",
    },
    {
      icon: Coins,
      label: "Reclaimable rent",
      value: sol(t.reclaimableLamports),
      sub: `${closable} account${closable === 1 ? "" : "s"} to close${rentUsd != null ? ` · ${money(rentUsd, currency)}` : ""}`,
      hint: "Exact lamports held by the token accounts of dead and empty tokens, read from Solana RPC. Closing an account returns them to you.",
    },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((it) => (
        <Tooltip key={it.label}>
          <TooltipTrigger asChild>
            <Card className="gap-0 py-4">
              <CardContent className="px-4">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <it.icon className="size-3.5" /> {it.label}
                </div>
                <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{it.value}</div>
                <div className={`mt-1 text-xs ${it.accent ? "text-destructive" : "text-muted-foreground"}`}>{it.sub}</div>
              </CardContent>
            </Card>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-72 text-xs">
            {it.hint}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}
