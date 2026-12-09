# Stocktake

Is the treasury still there? An onchain watch over public companies that hold SOL.

Stocktake reconciles what each company reported (CoinGecko public treasury data and its filings) with what the Solana chain shows at accounts the company published or branded: its validators' stake by withdraw authority, its liquid staking token and stake pool, and attributable Kamino loans. It raises alerts on stake deactivations, LST supply moves and new stake accounts before the next quarterly filing, and builds a forced-seller ladder from disclosed lender triggers and live Kamino liquidation prices.

Every account carries a confidence level: published by the company, company-branded LST or validator, third-party label, or inferred. Alerts describe account movements ("SOL left company-branded pool fwdSOL"), never sales.

## API

```
cd api
pnpm install
SOLANA_RPC_URL=<mainnet rpc url> pnpm dev      # http://127.0.0.1:8081/v1/health
pnpm backfill fwdSOL dfdvSOL                    # rebuild LST supply history since 2026-09-01
pnpm test && pnpm typecheck
```

Optional env: `CG_API_KEY` (CoinGecko Pro) or `CG_DEMO_KEY`, `PORT`, `DB_PATH`, `SERVER_KEYPAIR_PATH` (daily memo commitment).

## Web

The site in `web/` (Next.js) reads the API above. Live: https://getstocktake.vercel.app

```
cd web
pnpm install
pnpm dev                                        # http://localhost:3000, reads the public API
NEXT_PUBLIC_API_URL=http://127.0.0.1:8081 pnpm dev   # or point it at a local API
pnpm build && pnpm start                        # production build
```

Pages regenerate every 60 seconds from the API. `pnpm snapshot` (also run before every build) saves the API's responses to `web/src/snapshot/data.json`; when the API does not answer, pages render that snapshot and say how old it is.

More documentation to come.
