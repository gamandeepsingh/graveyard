"use client";

import { useMemo, type ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";

export function Providers({ children }: { children: ReactNode }) {
  // All RPC traffic goes through our allowlisted proxy, so no RPC key ships to the browser.
  const endpoint = useMemo(
    () => `${typeof window === "undefined" ? "http://localhost:3000" : window.location.origin}/api/rpc`,
    [],
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed" }}>
        {/* Wallet Standard auto-detects Phantom, Solflare, Backpack and others, so no adapters are listed. */}
        <WalletProvider wallets={[]} autoConnect>
          <TooltipProvider delayDuration={150}>
            {children}
            <Toaster richColors position="bottom-right" />
          </TooltipProvider>
        </WalletProvider>
      </ConnectionProvider>
    </ThemeProvider>
  );
}
