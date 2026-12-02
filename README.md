# Graveyard

**What your Solana wallet is really worth, and a one-signature cleanup for everything that isn't.**

Wallets and portfolio trackers value every token at its last traded price. For long-tail tokens that number is fiction: there is often not enough liquidity to sell, or no market at all. Graveyard prices each position at what it would actually sell for, finds the dead ones, and cleans them up:

- **Sell** at-risk tokens that still have buyers, through Jupiter.
- **Burn** dead tokens and **close** their accounts, returning roughly 0.002 SOL of rent per account.
- **Close** empty token accounts that are still holding rent.
- **Export** a loss report in your currency: cost basis, exit value and harvestable loss per token, with transaction links.

Built for the [Long Tail hackathon](https://superteam.fun/earn/hackathon/long-tail) (CoinGecko API x Superteam), Consumer Apps track. All work in this repository was built from 1 December 2026.

<!-- Screenshots: add 2-4 images or GIFs here before submitting (landing, scan results, cleanup dialog, CSV). -->

## How it works

1. Paste any Solana address, or connect a wallet. Scanning is read-only.
2. Graveyard pulls balances, PnL and token security from the CoinGecko API, and token accounts from Solana RPC.
3. Each token is classified with fixed, documented rules (below). Every figure links to the API call behind it.
4. Select what to clean up. Each transaction is **simulated against mainnet** before you sign, and you approve everything in **one wallet prompt**.

### Classification rules

| Status | Rule | Action |
| --- | --- | --- |
| Dead | No price and no liquidity, under $1,000 of total pool liquidity, or worth under $1 to sell | Burn and close |
| At risk | Over 10% price impact to exit, under $25,000 liquidity, live mint or freeze authority, honeypot flag, top 10 holders over 60%, developer holding over 20%, or GeckoTerminal score under 30 | Sell (opt-in) |
| Empty | Token account with a zero balance | Close |
| Healthy | Tradable, no flags | None |
| Protected | SOL, major stablecoins, liquid-staked SOL | Never touched |
| Skipped | NFTs, frozen accounts, Token-2022 accounts that cannot be closed | Never touched |

Thresholds live in [`lib/constants.ts`](lib/constants.ts) and the rules in [`lib/analysis.ts`](lib/analysis.ts).

### Real exit value

The exit estimate treats a token's total pool liquidity (CoinGecko `total_reserve_in_usd`) as constant-product depth. One side of a pool holds about half its reserve, so selling value `V` into depth `D = reserve / 2` returns `V x D / (D + V)`, minus a 0.3% fee. It is deliberately conservative: concentrated-liquidity pools and multi-pool routing usually do better. Any row can be checked against a **live Jupiter quote** with one click. On 2 Dec 2026, for a $19,428 WOJAK position, the estimate was $16,527 and Jupiter quoted $17,220.

### Harvestable loss

From CoinGecko wallet PnL: `average buy price x tokens still held from purchases`, minus what exiting returns (the Jupiter or estimated sale value for at-risk tokens, zero for burned tokens). Airdropped or transferred-in tokens carry no cost basis, so losses are never overstated. This is information, not tax advice. Rules for crypto losses differ by country.

## How CoinGecko API is used

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/wallets/{address}/balances?networks=solana` | Every holding with balance, USD price, 24h change and total pool liquidity per token. This drives paper value, the exit estimate and the dead-token rules. |
| `GET /onchain/wallets/{address}/pnl?networks=solana` | Average buy price, buy and sell amounts, realized and unrealized PnL per token. This drives cost basis and harvestable loss. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint and freeze authority, honeypot flag, top-10 holder share, developer holding and GeckoTerminal score. This drives the at-risk rules. |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Names, logos and prices for tokens the wallet endpoint did not price, up to 50 per call. |
| `GET /simple/price?ids=solana` | SOL price, used to value reclaimable rent. |
| `GET /exchange_rates` | USD to 15 fiat currencies for the report. |

A typical scan of a wallet with 30 tokens uses about 12 CoinGecko calls. Requests are throttled to stay under the Analyst plan's 500 calls per minute, retried with backoff on 429, and cached for 1 to 10 minutes. The API key is only read on the server.

## How Solana is used

- **Reads:** `getTokenAccountsByOwner` for both the Token program and Token-2022 finds every token account, its exact rent lamports, frozen state, and Token-2022 extensions that block closing (withheld transfer fees, confidential balances).
- **Burn and close:** `burnChecked` and `closeAccount` instructions (`@solana/spl-token`), packed greedily into v0 transactions up to the 1,232-byte limit, with a compute-unit limit sized per instruction and a priority fee from `getRecentPrioritizationFees`.
- **Sell:** Jupiter Swap API v2 (`/order` with the wallet as taker, then `/execute`) to USDC.
- **Safety:** every cleanup transaction is simulated before signing. Protected assets, NFTs and frozen accounts are never included. Burning requires an explicit confirmation. Rent always returns to the owner.
- **Wallets:** Wallet Standard via `@solana/wallet-adapter-react` (Phantom, Solflare, Backpack and others are detected automatically). All RPC traffic from the browser goes through an allowlisted server proxy (`/api/rpc`), so no RPC key ships to the client.

## Run it locally

Requires Node.js 20 or newer.

```bash
git clone <this repo>
cd graveyard
npm install
cp .env.example .env    # then add your CoinGecko API key
npm run dev             # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build && npm start` | Production build |
| `npm test` | Unit tests for classification, loss math and transaction packing |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |

## Architecture

```
Browser (Next.js client)                      Next.js route handlers (server)
  Scan form, results, cleanup dialog            /api/scan     CoinGecko balances, PnL, token info + Solana RPC -> rules
  Builds burn/close transactions locally  -->   /api/quote    Jupiter /order (quote, or unsigned tx with taker)
  Wallet signs all transactions at once         /api/execute  Jupiter /execute
  CSV report in the chosen currency             /api/rpc      Allowlisted JSON-RPC proxy
                                                /api/fx       CoinGecko exchange rates
```

| Path | Contents |
| --- | --- |
| `lib/analysis.ts` | Pure rules: exit estimate, classification, cost basis and loss |
| `lib/server/scan.ts` | Scan orchestration and data provenance |
| `lib/server/coingecko.ts` | Typed CoinGecko client with throttling, retries and caching |
| `lib/client/cleanup.ts` | Burn and close instruction packing |
| `components/cleanup-dialog.tsx` | Simulate, sign, send and confirm flow |

Stack: Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, lucide icons, `@solana/web3.js`, `@solana/spl-token`, `@solana/wallet-adapter-react`, Vitest.

## Attribution

Market, liquidity, security and PnL data provided by [CoinGecko](https://www.coingecko.com/en/api). Swaps routed by [Jupiter](https://jup.ag).
