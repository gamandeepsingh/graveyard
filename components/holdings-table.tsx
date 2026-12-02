"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SourceInfo } from "@/components/source-info";
import { STATUS_META } from "@/components/status";
import { explorerToken, explorerTx } from "@/lib/client/solana";
import { isSelectable, type ActionRecord, type LiveQuote } from "@/lib/client/state";
import { money, pct, shortAddr, sol, tokenAmount, type Currency } from "@/lib/format";
import type { Holding, Status } from "@/lib/types";
import { cn } from "@/lib/utils";

const TABS: Status[] = ["dead", "dying", "empty", "alive", "protected", "skipped"];

interface Props {
  holdings: Holding[];
  currency: Currency;
  selected: Set<string>;
  onSelect: (mints: string[], on: boolean) => void;
  quotes: Record<string, LiveQuote>;
  onVerify: (h: Holding) => void;
  done: Map<string, ActionRecord>;
}

export function HoldingsTable({ holdings, currency, selected, onSelect, quotes, onVerify, done }: Props) {
  const counts = useMemo(() => {
    const c = Object.fromEntries(TABS.map((s) => [s, 0])) as Record<Status, number>;
    for (const h of holdings) c[h.status]++;
    return c;
  }, [holdings]);
  const [tab, setTab] = useState<Status>(() => TABS.find((s) => counts[s] > 0) ?? "dead");

  const rows = holdings.filter((h) => h.status === tab);
  const selectableRows = rows.filter((h) => isSelectable(h, done));
  const allOn = selectableRows.length > 0 && selectableRows.every((h) => selected.has(h.mint));
  const someOn = selectableRows.some((h) => selected.has(h.mint));
  const actionable = tab === "dead" || tab === "dying" || tab === "empty";

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex flex-col gap-3 border-b p-3 sm:flex-row sm:items-center">
        <Tabs value={tab} onValueChange={(v) => setTab(v as Status)} className="min-w-0">
          <TabsList className="max-w-full overflow-x-auto">
            {TABS.map((s) => {
              const M = STATUS_META[s];
              return (
                <TabsTrigger key={s} value={s} disabled={counts[s] === 0} className="gap-1.5">
                  <M.icon className={cn("size-3.5", counts[s] && M.text)} />
                  {M.label}
                  <span className="text-muted-foreground tabular-nums">{counts[s]}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        <p className="text-xs text-muted-foreground sm:ml-auto sm:max-w-sm sm:text-right">{STATUS_META[tab].blurb}</p>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {actionable && (
                <TableHead className="w-10 pl-4">
                  <Checkbox
                    aria-label="Select all"
                    checked={allOn ? true : someOn ? "indeterminate" : false}
                    disabled={!selectableRows.length}
                    onCheckedChange={(v) => onSelect(selectableRows.map((h) => h.mint), v === true)}
                  />
                </TableHead>
              )}
              <TableHead className={cn(!actionable && "pl-4")}>Token</TableHead>
              {tab === "empty" ? (
                <>
                  <TableHead className="text-right">Accounts</TableHead>
                  <TableHead className="text-right">Rent to reclaim</TableHead>
                </>
              ) : (
                <>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="text-right">Paper value</TableHead>
                  {tab !== "dead" && <TableHead className="text-right">Exit value</TableHead>}
                  <TableHead className="text-right">Liquidity</TableHead>
                  {(tab === "dead" || tab === "dying") && (
                    <>
                      <TableHead className="text-right">Cost basis</TableHead>
                      <TableHead className="text-right">Loss to harvest</TableHead>
                    </>
                  )}
                  {tab === "dead" && <TableHead className="text-right">Rent</TableHead>}
                </>
              )}
              <TableHead className="w-10 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((h) => {
              const rec = done.get(h.mint);
              const selectable = isSelectable(h, done);
              return (
                <TableRow key={h.mint} data-state={selected.has(h.mint) ? "selected" : undefined}>
                  {actionable && (
                    <TableCell className="pl-4">
                      {rec ? (
                        <DoneMark rec={rec} />
                      ) : (
                        <Checkbox
                          aria-label={`Select ${h.symbol}`}
                          checked={selected.has(h.mint)}
                          disabled={!selectable}
                          onCheckedChange={(v) => onSelect([h.mint], v === true)}
                        />
                      )}
                    </TableCell>
                  )}
                  <TableCell className={cn("max-w-80 min-w-56", !actionable && "pl-4")}>
                    <TokenCell h={h} />
                  </TableCell>
                  {tab === "empty" ? (
                    <>
                      <Num>{h.accounts.length}</Num>
                      <Num>{sol(h.rentLamports)}</Num>
                    </>
                  ) : (
                    <>
                      <Num>{tokenAmount(h.balance)}</Num>
                      <Num muted={h.paperValueUsd == null}>{money(h.paperValueUsd, currency)}</Num>
                      {tab !== "dead" && (
                        <TableCell className="text-right whitespace-nowrap">
                          <ExitCell h={h} q={quotes[h.mint]} currency={currency} onVerify={tab === "dying" || tab === "alive" ? onVerify : undefined} />
                        </TableCell>
                      )}
                      <Num muted={h.liquidityUsd == null}>{money(h.liquidityUsd, currency, { compact: true })}</Num>
                      {(tab === "dead" || tab === "dying") && (
                        <>
                          <Num muted={!h.pnl?.remainingCostUsd}>
                            {h.pnl?.remainingCostUsd ? money(h.pnl.remainingCostUsd, currency) : <NoHistory />}
                          </Num>
                          <Num className={h.harvestableLossUsd > 0 ? "font-medium text-destructive" : "text-muted-foreground"}>
                            {h.harvestableLossUsd > 0 ? `−${money(h.harvestableLossUsd, currency)}` : "—"}
                          </Num>
                        </>
                      )}
                      {tab === "dead" && <Num muted={!h.rentLamports}>{h.rentLamports ? sol(h.rentLamports) : "—"}</Num>}
                    </>
                  )}
                  <TableCell className="pr-4">
                    <SourceInfo sources={{ ...h.sources, quote: quotes[h.mint]?.source }} />
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-sm text-muted-foreground">
                  Nothing in this group.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function Num({ children, muted, className }: { children: React.ReactNode; muted?: boolean; className?: string }) {
  return (
    <TableCell className={cn("text-right whitespace-nowrap tabular-nums", muted && "text-muted-foreground", className)}>
      {children}
    </TableCell>
  );
}

function NoHistory() {
  return (
    <Tooltip>
      <TooltipTrigger className="cursor-help underline decoration-dotted underline-offset-4">No buys</TooltipTrigger>
      <TooltipContent className="max-w-60 text-xs">
        CoinGecko has no purchase history for this token in this wallet, usually because it was airdropped or
        transferred in. It carries no cost basis, so no loss is counted.
      </TooltipContent>
    </Tooltip>
  );
}

function TokenCell({ h }: { h: Holding }) {
  const isNative = h.mint.startsWith("native:");
  const [first, ...rest] = h.reasons;
  return (
    <div className="flex items-start gap-3">
      <TokenIcon h={h} />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-medium">{h.symbol}</span>
          <span className="truncate text-xs text-muted-foreground">{h.name}</span>
          {!isNative && (
            <a
              href={explorerToken(h.mint)}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
              title={h.mint}
            >
              {shortAddr(h.mint)}
            </a>
          )}
        </div>
        <p className="mt-0.5 text-xs text-pretty whitespace-normal text-muted-foreground">
          {first}
          {rest.length > 0 && (
            <Tooltip>
              <TooltipTrigger className="ml-1 cursor-help font-medium text-foreground underline decoration-dotted underline-offset-4">
                +{rest.length} more
              </TooltipTrigger>
              <TooltipContent className="max-w-72 text-xs">
                <ul className="list-disc space-y-1 pl-4">
                  {rest.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </TooltipContent>
            </Tooltip>
          )}
        </p>
      </div>
    </div>
  );
}

function TokenIcon({ h }: { h: Holding }) {
  const [broken, setBroken] = useState(false);
  if (h.image && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={h.image}
        alt=""
        loading="lazy"
        onError={() => setBroken(true)}
        className="mt-0.5 size-8 shrink-0 rounded-full border bg-muted object-cover"
      />
    );
  }
  return (
    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted text-[11px] font-semibold text-muted-foreground">
      {h.symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}

function ExitCell({
  h,
  q,
  currency,
  onVerify,
}: {
  h: Holding;
  q?: LiveQuote;
  currency: Currency;
  onVerify?: (h: Holding) => void;
}) {
  const live = q && !q.loading && q.tradable && q.outUsd != null;
  return (
    <div className="flex flex-col items-end gap-0.5">
      <div className="flex items-center gap-1.5 tabular-nums">
        {live ? (
          <Tooltip>
            <TooltipTrigger className="font-medium">{money(q.outUsd!, currency)}</TooltipTrigger>
            <TooltipContent className="text-xs">
              Live Jupiter quote to USDC. CoinGecko estimate: {money(h.exitValueUsd, currency)}
            </TooltipContent>
          </Tooltip>
        ) : (
          <span>{money(h.exitValueUsd, currency)}</span>
        )}
        {onVerify && BigInt(h.balanceRaw) > BigInt(0) && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Get a live Jupiter quote"
                disabled={q?.loading}
                onClick={() => onVerify(h)}
              >
                {q?.loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              </Button>
            </TooltipTrigger>
            <TooltipContent className="text-xs">Check against a live Jupiter quote</TooltipContent>
          </Tooltip>
        )}
      </div>
      <span className="text-[11px] text-muted-foreground">
        {live
          ? `Jupiter · ${pct(q.impactPct ?? null)} impact`
          : q && !q.loading && q.tradable === false
            ? "Jupiter: no route"
            : q?.error
              ? q.error
              : h.exitImpactPct != null && h.status !== "protected"
                ? `est. ${pct(h.exitImpactPct)} impact`
                : ""}
      </span>
    </div>
  );
}

function DoneMark({ rec }: { rec: ActionRecord }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {rec.signature ? (
          <a href={explorerTx(rec.signature)} target="_blank" rel="noreferrer" className="inline-flex">
            {rec.ok ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-destructive" />}
          </a>
        ) : (
          <XCircle className="size-4 text-destructive" />
        )}
      </TooltipTrigger>
      <TooltipContent className="max-w-64 text-xs">
        {rec.ok ? `${rec.action === "sell" ? "Sold" : rec.action === "burn" ? "Burned and closed" : "Closed"}. ` : `Failed: ${rec.error}. `}
        {rec.signature && (
          <span className="inline-flex items-center gap-1">
            View transaction <ExternalLink className="size-3" />
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
