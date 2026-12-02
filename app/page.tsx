"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { AlertTriangle, ArrowRightLeft, Check, Copy, ExternalLink, Flame, Loader2, PackageOpen, RotateCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CleanupDialog } from "@/components/cleanup-dialog";
import { HoldingsTable } from "@/components/holdings-table";
import { Landing, ScanForm } from "@/components/landing";
import { ReportPanel } from "@/components/report-panel";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { Summary } from "@/components/summary";
import { explorerAccount } from "@/lib/client/solana";
import { closableAccounts, isSelectable, type ActionRecord, type LiveQuote } from "@/lib/client/state";
import { money, shortAddr, sol, timeAgo, USD, type Currency } from "@/lib/format";
import type { Holding, ScanResult } from "@/lib/types";

type Rates = Record<string, { name: string; unit: string; perUsd: number }>;

export default function Home() {
  const { publicKey, connected } = useWallet();
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [loadingWallet, setLoadingWallet] = useState<string | null>(null);
  const [error, setError] = useState<{ wallet: string; message: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [done, setDone] = useState<Map<string, ActionRecord>>(new Map());
  const [currency, setCurrency] = useState<Currency>(USD);
  const [rates, setRates] = useState<{ rates: Rates; fetchedAt: string } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const runScan = useCallback(async (wallet: string, opts: { keepLog?: boolean } = {}) => {
    setLoadingWallet(wallet);
    setError(null);
    window.history.replaceState(null, "", `?wallet=${wallet}`);
    try {
      const res = await fetch(`/api/scan?wallet=${encodeURIComponent(wallet)}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Scan failed (${res.status})`);
      const result = body as ScanResult;
      setScan(result);
      setQuotes({});
      if (!opts.keepLog) setDone(new Map());
      // Pre-select only the safe, obvious cleanup: dead tokens and empty accounts. Sales are opt-in.
      setSelected(
        new Set(
          result.holdings
            .filter((h) => (h.status === "dead" || h.status === "empty") && closableAccounts(h).length > 0)
            .map((h) => h.mint),
        ),
      );
    } catch (e) {
      setError({ wallet, message: e instanceof Error ? e.message : String(e) });
      setScan(null);
    } finally {
      setLoadingWallet(null);
    }
  }, []);

  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get("wallet");
    if (w) runScan(w);
    fetch("/api/fx")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b && setRates({ rates: b.rates, fetchedAt: b.source.fetchedAt }))
      .catch(() => undefined);
  }, [runScan]);

  const goHome = () => {
    setScan(null);
    setError(null);
    window.history.replaceState(null, "", "/");
  };

  const verify = useCallback(async (h: Holding) => {
    setQuotes((q) => ({ ...q, [h.mint]: { loading: true } }));
    try {
      const res = await fetch(`/api/quote?${new URLSearchParams({ mint: h.mint, amount: h.balanceRaw })}`);
      const b = await res.json();
      if (!res.ok) throw new Error(res.status === 429 ? "Jupiter rate limit, retry shortly" : (b.error ?? "Quote failed"));
      setQuotes((q) => ({
        ...q,
        [h.mint]: { loading: false, tradable: b.tradable, outUsd: b.outUsd, impactPct: b.priceImpactPct, reason: b.reason, source: b.source },
      }));
    } catch (e) {
      setQuotes((q) => ({ ...q, [h.mint]: { loading: false, error: e instanceof Error ? e.message : String(e) } }));
    }
  }, []);

  const onSelect = useCallback((mints: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const m of mints) {
        if (on) next.add(m);
        else next.delete(m);
      }
      return next;
    });
  }, []);

  const chosen = useMemo(
    () => (scan ? scan.holdings.filter((h) => selected.has(h.mint) && isSelectable(h, done)) : []),
    [scan, selected, done],
  );
  const plan = useMemo(() => {
    const dead = chosen.filter((h) => h.status === "dead");
    const empty = chosen.filter((h) => h.status === "empty");
    const sells = chosen.filter((h) => h.status === "dying");
    return {
      dead,
      empty,
      sells,
      rent: [...dead, ...empty].reduce((n, h) => n + h.rentLamports, 0),
      proceeds: sells.reduce((n, h) => n + (h.exitValueUsd ?? 0), 0),
    };
  }, [chosen]);

  const isOwner = !!(scan && publicKey && publicKey.toBase58() === scan.wallet);
  const busy = loadingWallet !== null;

  return (
    <>
      <SiteHeader onHome={goHome} />
      <main className="flex flex-1 flex-col pb-28">
        {!scan && !busy && !error && <Landing onScan={(w) => runScan(w)} busy={busy} />}

        {(scan || busy || error) && (
          <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
            <ScanForm onScan={(w) => runScan(w)} busy={busy} size="sm" />

            {busy && <Loading wallet={loadingWallet!} />}

            {error && !busy && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Scan failed</AlertTitle>
                <AlertDescription className="flex flex-col gap-3">
                  <span>{error.message}</span>
                  <Button size="sm" variant="outline" className="w-fit" onClick={() => runScan(error.wallet)}>
                    <RotateCw data-icon="inline-start" /> Try again
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {scan && !busy && (
              <>
                <ScanHeader scan={scan} onRescan={() => runScan(scan.wallet, { keepLog: true })} />
                {scan.warnings.map((w) => (
                  <Alert key={w}>
                    <AlertTriangle />
                    <AlertDescription>{w}</AlertDescription>
                  </Alert>
                ))}
                <Summary scan={scan} currency={currency} />
                <HoldingsTable
                  key={scan.scannedAt}
                  holdings={scan.holdings}
                  currency={currency}
                  selected={selected}
                  onSelect={onSelect}
                  quotes={quotes}
                  onVerify={verify}
                  done={done}
                />
                <ReportPanel
                  scan={scan}
                  currency={currency}
                  rates={rates?.rates ?? null}
                  fxFetchedAt={rates?.fetchedAt ?? null}
                  onCurrency={setCurrency}
                  done={done}
                />
              </>
            )}
          </div>
        )}
      </main>
      <SiteFooter />

      {scan && !busy && chosen.length > 0 && (
        <ActionBar
          plan={plan}
          currency={currency}
          connected={connected}
          isOwner={isOwner}
          onReview={() => setDialogOpen(true)}
        />
      )}

      {scan && isOwner && dialogOpen && (
        <CleanupDialog
          key={scan.scannedAt}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          holdings={chosen}
          currency={currency}
          onRecords={(records) => {
            setDone((prev) => {
              const next = new Map(prev);
              for (const r of records) next.set(r.mint, r);
              return next;
            });
            const ok = records.filter((r) => r.ok).length;
            if (ok) toast.success(`${ok} of ${records.length} actions confirmed on-chain`);
            else if (records.length) toast.error("No actions landed. See details in the dialog.");
          }}
          onFinished={() => runScan(scan.wallet, { keepLog: true })}
        />
      )}
    </>
  );
}

function ScanHeader({ scan, onRescan }: { scan: ScanResult; onRescan: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Wallet</p>
        <div className="mt-1 flex items-center gap-1">
          <h1 className="font-mono text-lg font-semibold tracking-tight">{shortAddr(scan.wallet, 6)}</h1>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copy address"
            onClick={() => {
              navigator.clipboard.writeText(scan.wallet);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
          <Button variant="ghost" size="icon-sm" asChild aria-label="View on Solscan">
            <a href={explorerAccount(scan.wallet)} target="_blank" rel="noreferrer">
              <ExternalLink />
            </a>
          </Button>
        </div>
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground sm:ml-auto">
        <Tooltip>
          <TooltipTrigger className="cursor-help">
            Scanned {timeAgo(scan.scannedAt)} · {scan.apiCalls.coingecko} CoinGecko calls
          </TooltipTrigger>
          <TooltipContent className="text-xs">
            {scan.apiCalls.coingecko} CoinGecko API calls and {scan.apiCalls.rpc} Solana RPC calls for this scan
          </TooltipContent>
        </Tooltip>
        <Button variant="outline" size="sm" onClick={onRescan}>
          <RotateCw data-icon="inline-start" /> Rescan
        </Button>
      </div>
    </div>
  );
}

function Loading({ wallet }: { wallet: string }) {
  return (
    <div className="space-y-5" aria-busy>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Scanning <span className="font-mono">{shortAddr(wallet, 6)}</span>: balances, PnL and token security from
        CoinGecko, token accounts from Solana…
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[106px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}

function ActionBar({
  plan,
  currency,
  connected,
  isOwner,
  onReview,
}: {
  plan: { dead: Holding[]; empty: Holding[]; sells: Holding[]; rent: number; proceeds: number };
  currency: Currency;
  connected: boolean;
  isOwner: boolean;
  onReview: () => void;
}) {
  const parts = [
    plan.dead.length && { icon: Flame, text: `Burn ${plan.dead.length}` },
    plan.empty.length && { icon: PackageOpen, text: `Close ${plan.empty.length}` },
    plan.sells.length && { icon: ArrowRightLeft, text: `Sell ${plan.sells.length} (est. ${money(plan.proceeds, currency)})` },
  ].filter(Boolean) as Array<{ icon: typeof Flame; text: string }>;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {parts.map((p) => (
            <span key={p.text} className="inline-flex items-center gap-1.5">
              <p.icon className="size-4 text-muted-foreground" /> {p.text}
            </span>
          ))}
          {plan.rent > 0 && (
            <span className="inline-flex items-center gap-1.5 font-medium text-success">
              <Sparkles className="size-4" /> +{sol(plan.rent)} rent
            </span>
          )}
        </div>
        <div className="sm:ml-auto">
          {isOwner ? (
            <Button onClick={onReview} className="w-full sm:w-auto">
              Review cleanup
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              {connected
                ? "The connected wallet is not the one scanned. Connect the scanned wallet to clean up."
                : "Connect this wallet from the top bar to sign the cleanup."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
