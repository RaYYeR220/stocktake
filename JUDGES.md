# Reviewing Stocktake in five minutes

Everything runs against live data. No account, wallet or key needed. The 2:47 demo video: https://youtu.be/FRRuACgjrWA

## 1. The story on the home page (1 minute)

Open **https://getstocktake.vercel.app**. The object under the headline replays the real moves of fwdSOL, the liquid staking token Forward Industries brands: each grain is 1,000 fwdSOL, and they leave or return through the pool's withdraw authority on the dates the chain shows. Step through the moments with the arrow keys or the scrubber; each one links to its transaction on Solscan.

Below it: every company CoinGecko lists as holding SOL, with what it reported, what is verifiable at accounts it published or branded, and when its next filing is due.

## 2. One company in depth (2 minutes)

Open **https://getstocktake.vercel.app/c/forward**:

- reported (filing and CoinGecko) against verifiable on chain, and an upper bound that adds accounts linked by inference;
- every account grouped by confidence (published, company-branded, third-party label, inferred), each linked to Solscan;
- the moves, the loans and their triggers, and the sources: filing links and the CoinGecko responses behind each figure (endpoint, fetch time, SHA-256);
- what can't be checked, said plainly.

## 3. The ladder and the corrections (1 minute)

- **https://getstocktake.vercel.app/ladder**: drag the waterline to $50 and watch which collateral tips into "sellable". Switch off inferred legs to see what rests on disclosed numbers only.
- **https://getstocktake.vercel.app/corrections**: where CoinGecko's treasury figure, the latest filing and the chain disagree.

## 4. Check it yourself (1 minute)

- Raw API: https://stocktake.34-179-213-203.sslip.io/v1/companies, `/v1/company/forward`, `/v1/events`, `/v1/ladder?price=50`, `/v1/corrections`.
- Alerts as RSS: https://stocktake.34-179-213-203.sslip.io/v1/events.rss
- Daily snapshot commitments, as SPL Memos from the server wallet: https://solscan.io/account/4Rg27wn6cVm3EfpUZiTwfmVctp5pt4rrPe5HsK6VvySK
- Tests: `cd api && pnpm install && pnpm test`.

## Where each judging line is answered

| Judging line | Where to look |
|---|---|
| Usefulness | Moves flagged before the next filing; the ladder; per-company pages an analyst or journalist can cite |
| CoinGecko data at work | Public treasury entries, transaction history with source filings, holding charts, SOL price; corrections where CoinGecko and the filing disagree ([README](README.md#how-coingecko-api-is-used)) |
| Execution | The live site; [README: Run it](README.md#run-it); `pnpm test` |
| Solana integration | Stake accounts by withdraw authority, LST supply and mint/burn history, SPL stake pools, Kamino obligations, daily memo commitments ([README](README.md#how-solana-is-used)) |
| Design | https://getstocktake.vercel.app, including the share cards each page generates |
