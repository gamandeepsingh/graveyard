"use client";

import { Database, Info } from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import type { Source } from "@/lib/types";

const PROVIDER_LABEL: Record<Source["provider"], string> = {
  coingecko: "CoinGecko API",
  jupiter: "Jupiter Swap API",
  "solana-rpc": "Solana RPC",
};

const FIELD_LABEL: Record<string, string> = {
  balance: "Balance",
  price: "Price",
  liquidity: "Liquidity",
  security: "Security",
  pnl: "Cost basis and PnL",
  accounts: "Token accounts",
  quote: "Live quote",
};

/** Shows exactly which API call produced each figure in a row. */
export function SourceInfo({ sources, label = "Data sources" }: { sources: Record<string, Source | undefined>; label?: string }) {
  const entries = Object.entries(sources).filter((e): e is [string, Source] => !!e[1]);
  if (!entries.length) return null;
  return (
    <HoverCard openDelay={100} closeDelay={50}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Info className="size-3.5" />
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="left" align="center" className="w-80 p-0">
        <div className="flex items-center gap-2 border-b px-3 py-2 text-xs font-medium">
          <Database className="size-3.5 text-muted-foreground" /> {label}
        </div>
        <ul className="divide-y text-xs">
          {entries.map(([field, s]) => (
            <li key={field} className="grid gap-0.5 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{FIELD_LABEL[field] ?? field}</span>
                <span className="text-muted-foreground">{PROVIDER_LABEL[s.provider]}</span>
              </div>
              <code className="truncate font-mono text-[11px] text-muted-foreground">{s.endpoint}</code>
              <span className="text-[11px] text-muted-foreground">{new Date(s.fetchedAt).toLocaleTimeString()}</span>
            </li>
          ))}
        </ul>
      </HoverCardContent>
    </HoverCard>
  );
}
