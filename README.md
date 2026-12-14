# Stocktake

**Is the treasury still there?** Public companies that hold SOL report it once a quarter. The Solana accounts behind those reports move every day. Stocktake sets the two side by side and says when SOL leaves an account a company published, before the next filing does.

Live: **https://getstocktake.vercel.app** · Demo (2:47): https://youtu.be/FRRuACgjrWA · RSS: [events.rss](https://stocktake.34-179-213-203.sslip.io/v1/events.rss) · Data by [CoinGecko API](https://www.coingecko.com/en/api)

Built from scratch for CoinGecko × Superteam's Long Tail hackathon, December 2026.

![The home page: fwdSOL leaving and returning through the pool's withdraw authority, replayed from chain data](docs/screenshots/home.png)

## What it shows

- **Reported against verifiable.** For each company, what it reported (its latest filing and CoinGecko's public treasury entry) next to what sits at Solana accounts it published or branded: stake on its validators under its own withdraw authority, its liquid staking token's pool, and attributable Kamino loans. An upper bound adds accounts linked by inference and says so.
- **Moves between filings.** LST supply changes, stake deactivations and new stake accounts, each with the transaction on Solscan. The liquid staking token fwdSOL, branded by Forward Industries, went from 3,669,737 to 925,389 supply on Dec 4 and 5, back to 2,722,614 on Dec 8, and to 1,800,533 on Dec 9; the home page replays those moves from the live data.
- **The ladder.** SOL that becomes sellable as the SOL price falls: lenders' margin-call and hard triggers from filings, and Kamino liquidation prices read from the chain. Drag the price or type one.
- **Corrections.** Where CoinGecko's treasury figure, the latest filing and the chain disagree. CoinGecko lists 21.0% more SOL for SOL Strategies than its latest filing.

Every account, event and ladder leg carries a confidence level: **published** by the company, **company-branded** (its own LST or validator), **third-party label**, or **inferred**. Stocktake describes where SOL moved ("SOL left company-branded pool fwdSOL"), never why, and never calls a move a sale.

## Screenshots

The home page (above) replays the real fwdSOL moves: each grain is 1,000 fwdSOL leaving or returning through the pool's withdraw authority on the dates the chain shows.

![Forward Industries: reported against verifiable on chain, accounts by confidence, the moves](docs/screenshots/company.png)

A company page: what was reported, what is verifiable at accounts the company published or branded, every account with its confidence level, and the moves.

![The ladder: SOL that could become sellable as the SOL price falls, from lenders' triggers and Kamino liquidation prices](docs/screenshots/ladder.png)

The ladder: drag the SOL price and watch collateral tip into margin call or into what a lender may sell. Assumption-based legs are marked inferred.

## How CoinGecko API is used

| Endpoint | What for |
|---|---|
| `/companies/public_treasury/solana` | Which public companies report SOL, and how much |
| `/public_treasury/{entity_id}` | Each company's reported holdings |
| `/public_treasury/{entity_id}/transaction_history` | Reported purchases and sales with their source filings, used for the reported timeline and the corrections |
| `/public_treasury/{entity_id}/solana/holding_chart` | Reported holdings over time |
| `/coins/solana/history` | SOL's price on a past date, for loan collateral fixed at a date |
| `/simple/price` | Live SOL price for the ladder and USD values |
| `/onchain/networks/solana/tokens/{address}` | Onchain price of tokenized company shares where they trade on Solana |

Each response is stored with its endpoint, fetch time and the SHA-256 of the body, and the site links figures to those receipts.

## How Solana is used

- `getProgramAccounts` on the Stake program, filtered by vote account, lists every stake account delegated to a company's validators; each is grouped by withdraw authority, so only stake under the company's own authority counts toward its treasury.
- `getTokenSupply` reads each company-branded LST's supply every hour; `getSignaturesForAddress` and `getTransaction` rebuild its mint and burn history.
- `getAccountInfo` and `getMultipleAccounts` decode the SPL stake pools and Kamino obligations (collateral, debt and liquidation price).
- A daily SPL Memo (`stocktake:v1:day:<date>:sha256:<hash>`) commits the SHA-256 of that day's snapshot export from the server's wallet, so the history can't be rewritten later.

## Run it

**API** (Node 24, TypeScript, Hono, `node:sqlite`, `@solana/kit`):

```sh
cd api
cp .env.example .env      # set SOLANA_RPC_URL; a CoinGecko key is optional
pnpm install
pnpm dev                  # http://127.0.0.1:8081/v1/health
pnpm backfill fwdSOL dfdvSOL   # rebuild LST supply history since 2026-09-01
pnpm test                 # 97 tests
```

Routes: `/v1/companies`, `/v1/company/:id`, `/v1/ladder?price=`, `/v1/events`, `/v1/events.rss`, `/v1/corrections`, `/v1/health`. Every variable is described in [`api/.env.example`](api/.env.example).

**Web** (Next.js) reads the public API by default:

```sh
cd web
pnpm install
pnpm dev                                        # http://localhost:3000
NEXT_PUBLIC_API_URL=http://127.0.0.1:8081 pnpm dev   # or point it at a local API
pnpm build && pnpm start
```

Pages regenerate every 60 seconds. `pnpm snapshot` (also run before every build) saves the API's responses to `web/src/snapshot/data.json`; when the API does not answer, pages render that snapshot and say how old it is.

## Limits

- Stocktake only sees accounts a company published or branded, plus accounts linked by inference (marked as such). Custodied SOL with no published address can't be checked, and the site says so per company.
- fwdSOL supply history before Nov 13 does not reconcile with Forward's 10-Q (3,754,000 fwdSOL pledged on Aug 3 against a rebuilt supply of about 1.66M), so that part of the history is flagged unverified.
- Lender triggers are placed on the ladder only where the filings disclose them. Forward's Erebor collateral is not disclosed; its ladder leg assumes collateral posted at the 65% initial LTV and is marked inferred.
- The wallets that redeemed and re-deposited fwdSOL are not publicly tied to any company.

## License

MIT. Data by [CoinGecko API](https://www.coingecko.com/en/api).
