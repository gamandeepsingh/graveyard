"use client";

import { useState } from "react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { Check, ChevronDown, Copy, ExternalLink, LogOut, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { explorerAccount } from "@/lib/client/solana";
import { shortAddr } from "@/lib/format";

export function WalletButton() {
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const installed = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );

  async function choose(name: (typeof wallets)[number]["adapter"]["name"]) {
    select(name);
    setOpen(false);
    // select() triggers autoConnect; call connect explicitly for wallets that need it.
    setTimeout(() => connect().catch(() => undefined), 50);
  }

  if (connected && publicKey) {
    const address = publicKey.toBase58();
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="gap-2 font-mono text-xs">
            {wallet?.adapter.icon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={wallet.adapter.icon} alt="" className="size-4 rounded-sm" />
            ) : (
              <Wallet />
            )}
            {shortAddr(address)}
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            Connected with {wallet?.adapter.name}
          </DropdownMenuLabel>
          <DropdownMenuItem
            onSelect={() => {
              navigator.clipboard.writeText(address);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? <Check /> : <Copy />} Copy address
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={explorerAccount(address)} target="_blank" rel="noreferrer">
              <ExternalLink /> View on Solscan
            </a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => disconnect()}>
            <LogOut /> Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={connecting} className="gap-2">
        <Wallet />
        {connecting ? "Connecting…" : "Connect wallet"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Connect a wallet</DialogTitle>
            <DialogDescription>
              Connecting lets you sign cleanup transactions. Graveyard never holds your funds or keys.
            </DialogDescription>
          </DialogHeader>
          {installed.length ? (
            <div className="grid gap-2">
              {installed.map((w) => (
                <Button
                  key={w.adapter.name}
                  variant="outline"
                  className="h-11 justify-start gap-3"
                  onClick={() => choose(w.adapter.name)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" className="size-5 rounded" />
                  {w.adapter.name}
                  <span className="ml-auto text-xs text-muted-foreground">Detected</span>
                </Button>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No Solana wallet extension found. Install{" "}
              <a className="text-foreground underline" href="https://phantom.com" target="_blank" rel="noreferrer">
                Phantom
              </a>
              ,{" "}
              <a className="text-foreground underline" href="https://solflare.com" target="_blank" rel="noreferrer">
                Solflare
              </a>{" "}
              or{" "}
              <a className="text-foreground underline" href="https://backpack.app" target="_blank" rel="noreferrer">
                Backpack
              </a>
              , then reload. You can still scan any address without connecting.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
