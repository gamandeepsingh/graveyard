"use client";

import { Download, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { buildCsv, downloadText } from "@/lib/client/report";
import type { ActionRecord } from "@/lib/client/state";
import { money, type Currency } from "@/lib/format";
import type { ScanResult } from "@/lib/types";

/** Fiat currencies offered in the report, in display order. Rates come live from CoinGecko. */
export const REPORT_CURRENCIES = ["usd", "eur", "gbp", "inr", "cad", "aud", "jpy", "sgd", "chf", "brl", "ngn", "php", "myr", "krw", "aed"];

interface Props {
  scan: ScanResult;
  currency: Currency;
  rates: Record<string, { name: string; unit: string; perUsd: number }> | null;
  fxFetchedAt: string | null;
  onCurrency: (c: Currency) => void;
  done: Map<string, ActionRecord>;
}

export function ReportPanel({ scan, currency, rates, fxFetchedAt, onCurrency, done }: Props) {
  const options = REPORT_CURRENCIES.filter((c) => c === "usd" || rates?.[c]);
  const actions = [...done.values()].filter((r) => r.ok).length;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
          <FileSpreadsheet className="size-4 text-muted-foreground" />
        </span>
        <div>
          <p className="text-sm font-medium">Loss report</p>
          <p className="text-xs text-muted-foreground">
            Cost basis, exit value and harvestable loss per token
            {actions ? `, with ${actions} confirmed action${actions === 1 ? "" : "s"}` : ""}. Total{" "}
            {money(scan.totals.harvestableLossUsd, currency)}.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:ml-auto">
        <Select
          value={currency.code}
          onValueChange={(code) => {
            if (code === "usd") return onCurrency({ code: "usd", unit: "$", perUsd: 1 });
            const r = rates?.[code];
            if (r) onCurrency({ code, unit: r.unit, perUsd: r.perUsd });
          }}
        >
          <SelectTrigger className="w-28" aria-label="Report currency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((c) => (
              <SelectItem key={c} value={c}>
                {c.toUpperCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          onClick={() =>
            downloadText(
              `graveyard-${scan.wallet.slice(0, 6)}-${scan.scannedAt.slice(0, 10)}-${currency.code}.csv`,
              buildCsv(scan, currency, done, fxFetchedAt),
            )
          }
        >
          <Download data-icon="inline-start" /> Download CSV
        </Button>
      </div>
    </div>
  );
}
