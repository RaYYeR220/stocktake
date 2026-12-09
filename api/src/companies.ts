/**
 * Registry of public companies that hold SOL on their balance sheet, and of the
 * onchain accounts that can be tied to each of them.
 *
 * Every account carries a confidence level and a source. Values nobody has
 * published are null, never estimated here.
 */

export type Confidence = "published" | "branded" | "third_party" | "inferred";

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  published: "published by the company",
  branded: "company-branded LST or validator",
  third_party: "third-party label",
  inferred: "inferred",
};

/** Higher is stronger. */
export const CONFIDENCE_RANK: Record<Confidence, number> = { published: 4, branded: 3, third_party: 2, inferred: 1 };

export interface Source {
  label: string;
  url: string;
  /** Date the source speaks for (YYYY-MM-DD), when it has one. */
  asOf?: string;
}

export interface Validator {
  name: string;
  vote: string;
  identity: string | null;
  confidence: Confidence;
  source: Source;
  note?: string;
}

export interface LiquidStakingToken {
  symbol: string;
  mint: string;
  decimals: number;
  pool: string | null;
  poolProgram: string | null;
  withdrawAuthority: string | null;
  reserve: string | null;
  validatorList: string | null;
  /** Receives pool-token fees; every mint or burn of the LST passes through it. */
  managerFeeAccount: string | null;
  confidence: Confidence;
  /**
   * "whole": the company has said this LST is (essentially) its own position.
   * "unknown_share": the pool is open to outside depositors; the company's share is not published.
   */
  treasuryShare: "whole" | "unknown_share";
  source: Source;
  note?: string;
  /** Known limits of the reconstructed supply history. */
  historyNote?: string;
}

export interface WithdrawAuthority {
  address: string;
  label: string;
  confidence: Confidence;
  source: Source;
  note?: string;
}

export interface KaminoObligationRef {
  address: string;
  market: string;
  owner: string;
  confidence: Confidence;
  source: Source;
  note?: string;
}

export type TriggerKind = "margin_call" | "urgent_margin_call" | "ltv_cap" | "liquidation";

export interface LoanTrigger {
  kind: TriggerKind;
  /** "soft": the company can still cure (post collateral, repay). "hard": the lender may sell collateral. */
  level: "soft" | "hard";
  /** Collateral value / loan at which the trigger fires (1.5 = 150%; an 80% LTV is 1.25). */
  collateralRatio: number;
  /** The threshold as the filing words it. */
  threshold: string;
}

/** A SOL-secured loan or financing disclosed in filings. */
export interface Loan {
  id: string;
  lender: string;
  description: string;
  principalUsd: number | null;
  asOf: string;
  /** SOL (or SOL-equivalent) posted as collateral. */
  collateralSol: number | null;
  collateralBasis: "disclosed" | "computed" | null;
  /** Arithmetic and assumptions behind a computed collateral amount. */
  collateralComputation?: string;
  /** Ratio triggers; empty when the filing gives none. */
  triggers: LoanTrigger[];
  /** Triggers that are not tied to the SOL price (dates, equity tests, notices). */
  otherTriggers: string[];
  source: Source;
  extraSources?: Source[];
  quote: string | null;
  notes: string[];
}

export interface FilingCalendar {
  /** MM-DD of the fiscal year end. */
  fiscalYearEnd: string;
  /** Days after quarter end for the quarterly report (10-Q: 40 or 45). */
  quarterlyDays: number;
  /** Days after fiscal year end for the annual report (10-K: 60, 75 or 90). */
  annualDays: number;
  quarterlyForm: string;
  annualForm: string;
  filerCategory: string | null;
  source: Source;
}

export interface Disclosure {
  sol: number;
  asOf: string;
  source: Source;
  note?: string;
}

export interface TokenizedShare {
  symbol: string;
  issuer: string;
  mint: string;
  cgCoinId: string | null;
}

export interface Company {
  id: string;
  name: string;
  /** Name used in sentences ("Forward"). */
  shortName: string;
  ticker: string;
  exchange: string;
  cgEntityId: string;
  cgSymbol: string;
  cik: string | null;
  /** "watched": has company-linked onchain accounts. "reported_only": CoinGecko and filings only. */
  coverage: "watched" | "reported_only";
  validators: Validator[];
  lsts: LiquidStakingToken[];
  withdrawAuthorities: WithdrawAuthority[];
  kamino: KaminoObligationRef[];
  loans: Loan[];
  filingCalendar: FilingCalendar | null;
  latestDisclosure: Disclosure | null;
  tokenizedShares: TokenizedShare[];
  notes: string[];
}


/** SOL's CoinGecko price on 2026-11-16 (Erebor draw date), used only for the computed Erebor collateral. */
export const SOL_USD_2026_11_16 = 72.70941478301755;
const EREBOR_COLLATERAL_SOL = Math.round(50_000_000 / 0.65 / SOL_USD_2026_11_16);

const SANCTUM_SPL = "SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY";
const SPL_STAKE_POOL = "SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy";
export const KAMINO_MAIN_MARKET = "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF";

const forward: Company = {
  id: "forward",
  shortName: "Forward",
  name: "Forward Industries",
  ticker: "FWDI",
  exchange: "Nasdaq",
  cgEntityId: "forward-industries",
  cgSymbol: "FWDI.US",
  cik: "38264",
  coverage: "watched",
  validators: [
    {
      name: "Forward Industries",
      vote: "3JD3jMmnR6g88qff2WZ3cMHJRjJMUk9yVZtmYTYeFrXf",
      identity: "JD549HsbJHeEKKUrKgg4Fj2iyv2RGjsV7NTZjZUrHybB",
      confidence: "branded",
      source: { label: "Onchain validator info names Forward Industries (sol.forwardindustries.com)", url: "https://valscope.app/validator/3JD3jMmnR6g88qff2WZ3cMHJRjJMUk9yVZtmYTYeFrXf" },
      note: "Hosted by Galaxy. Stake delegated here is not automatically Forward's; see withdraw authorities.",
    },
  ],
  lsts: [
    {
      symbol: "fwdSOL",
      mint: "cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm",
      decimals: 9,
      pool: "2iZHumJq19hyCYkD3xFoZ6dbiFbJ5nqbwALMdJBYQsJa",
      poolProgram: SANCTUM_SPL,
      withdrawAuthority: "3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA",
      reserve: "FDjBN7LDysGEDvyy4hgh8sSP9ugVyGAS7spoYBkUnbTb",
      validatorList: "Gfj8Zfvwfb7Jw38GLBHHkCUpgonB477gPKK75KvRt4s4",
      managerFeeAccount: "65Yk58ozpXDEgywHewvP1Z7KWhW4w7aSftwiDrsj48V8",
      confidence: "branded",
      treasuryShare: "whole",
      source: {
        label: "Forward 8-K Ex. 99.1: 3.9M+ SOL-equivalent held as fwdSOL, pledged as collateral",
        url: "https://www.sec.gov/Archives/edgar/data/38264/000168316826008510/forward_ex9901.htm",
        asOf: "2026-11-09",
      },
      note: "Sanctum single-validator pool staking to Forward's validator. Pool open to outside holders, but Forward reported ~all of the supply as its own on Nov 9.",
      historyNote:
        "From Nov 13 2026 on, the reconstructed supply matches independent reads (about 3.72M fwdSOL / 3.94M SOL staked on Nov 26, 922,610 on Dec 8). " +
        "Before that it does not reconcile with Forward's 10-Q, which reports 3,754,000 fwdSOL pledged as collateral on Aug 3 2026 against about 1.66M reconstructed: " +
        "a burn that bypassed the pool's manager fee account (for example a direct token burn) would be missing from the index. Treat pre-November levels as unverified.",
    },
  ],
  withdrawAuthorities: [
    {
      address: "3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA",
      label: "fwdSOL stake pool withdraw authority",
      confidence: "branded",
      source: { label: "Program-derived from the fwdSOL pool and set as the fwdSOL mint authority (checked onchain)", url: "https://solscan.io/account/3ndMuPC9Cz5VC4RJkpoPaZz6Px6eVXtRenw9Yi1o2xnA" },
    },
    {
      address: "ANFko3U2ZseojGwtsuxXtL1qz6Cy3ELeVSjofeqESRps",
      label: "Withdrawer of a 1.25M SOL stake account created Dec 7 2026 on Forward's validator",
      confidence: "inferred",
      source: { label: "Stake account DoHbZ6…vLv, created 2026-12-07 23:12 UTC", url: "https://solscan.io/account/DoHbZ6XBVHsBpuMwnZRAaTK6vjzoUAEH7XGhm3MwvHLv", asOf: "2026-12-07" },
      note: "Not attributed by Forward or a public label. Inferred only from size, timing and the validator it chose.",
    },
  ],
  kamino: [],
  loans: [
    {
      id: "forward-erebor",
      lender: "Erebor Bank",
      description: "$50M term loan, SOFR + 1.50%, 2 years, secured by SOL and staked SOL held at BitGo",
      principalUsd: 50_000_000,
      asOf: "2026-11-16",
      collateralSol: EREBOR_COLLATERAL_SOL,
      collateralBasis: "computed",
      collateralComputation:
        `Not disclosed. Assumes collateral was posted at exactly the 65% initial LTV at SOL's Nov 16 2026 CoinGecko price of $${SOL_USD_2026_11_16.toFixed(3)}: $50,000,000 / 0.65 / $${SOL_USD_2026_11_16.toFixed(3)} = ${Math.round(EREBOR_COLLATERAL_SOL).toLocaleString("en-US")} SOL. More collateral means lower trigger prices.`,
      triggers: [
        { kind: "margin_call", level: "soft", collateralRatio: 1 / 0.75, threshold: "LTV reaches 75% (cure within 1 business day)" },
        { kind: "urgent_margin_call", level: "soft", collateralRatio: 1 / 0.8, threshold: "LTV reaches 80% (cure within 12 hours)" },
        { kind: "ltv_cap", level: "hard", collateralRatio: 1 / 0.85, threshold: "LTV may not exceed 85%" },
      ],
      otherTriggers: ["Collateral released at an LTV of 55% or below"],
      source: { label: "Forward 8-K, Erebor Bank loan (Nov 2026)", url: "https://www.sec.gov/Archives/edgar/data/38264/000168316826008965/forward_8k.htm", asOf: "2026-11-16" },
      extraSources: [{ label: "CoinGecko SOL price on 2026-11-16", url: "https://api.coingecko.com/api/v3/coins/solana/history?date=16-11-2026", asOf: "2026-11-16" }],
      quote: "If the LTV reaches 75% or 80%, the Lender may issue a margin call… The Company may not permit the LTV to exceed 85%",
      notes: ["Initial LTV 65%."],
    },
    {
      id: "forward-galaxy",
      lender: "Galaxy Digital LLC",
      description: "Institutional loans; $102.5M of the $120M are evergreen and callable at Galaxy's request",
      principalUsd: 120_000_000,
      asOf: "2026-08-03",
      collateralSol: 4_114_000,
      collateralBasis: "disclosed",
      collateralComputation: "199,000 SOL plus 3,754,000 fwdSOL (3,915,000 SOL-equivalent) pledged as of Aug 3 2026.",
      triggers: [
        { kind: "margin_call", level: "soft", collateralRatio: 1.74, threshold: "margin call spot rate of 174%" },
        { kind: "urgent_margin_call", level: "soft", collateralRatio: 1.36, threshold: "urgent margin call rate of 136%" },
      ],
      otherTriggers: ["$102.5M evergreen and callable when Galaxy requests repayment"],
      source: { label: "Forward 10-Q for the quarter ended Jun 30 2026", url: "https://www.sec.gov/Archives/edgar/data/38264/000168316826006270/forward_i10q-063026.htm", asOf: "2026-08-03" },
      extraSources: [{ label: "Forward 8-K, Galaxy term sheets (Mar 2026)", url: "https://www.sec.gov/Archives/edgar/data/38264/000168316826001997/forward_8k.htm", asOf: "2026-03-17" }],
      quote: "initial collateral level of 211%… margin call spot rate of 174%… urgent margin call rate of 136%",
      notes: [
        "Ratios were disclosed only for the first $40M of term sheets (Mar 2026); applying them to the whole $120M is an assumption.",
        "Galaxy has the right to sell, pledge or rehypothecate the collateral.",
        "Collateral is as of Aug 3 2026; fwdSOL supply has moved a lot since, so these trigger prices are stale.",
        "Forward reported $187.5M of institutional debt on Nov 9 2026, before the Erebor draw.",
      ],
    },
  ],
  filingCalendar: {
    fiscalYearEnd: "09-30",
    quarterlyDays: 45,
    annualDays: 90,
    quarterlyForm: "10-Q",
    annualForm: "10-K",
    filerCategory: "non-accelerated filer, smaller reporting company",
    source: { label: "Forward 10-K for FY2025 (cover page)", url: "https://www.sec.gov/Archives/edgar/data/38264/000168316825009068/forward_i10k-093025.htm" },
  },
  latestDisclosure: {
    sol: 8_727_694,
    asOf: "2026-11-09",
    source: {
      label: "Forward 8-K Ex. 99.1 (press release Nov 10 2026)",
      url: "https://www.sec.gov/Archives/edgar/data/38264/000168316826008510/forward_ex9901.htm",
      asOf: "2026-11-09",
    },
    note: "Includes fwdSOL and pledged SOL.",
  },
  tokenizedShares: [
    { symbol: "FWDI", issuer: "Backpack Securities", mint: "FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz", cgCoinId: "forward-industries-inc-backpack-securities" },
  ],
  notes: [
    "Nov 15 2026: Forward denied that a 1.78–1.88M SOL stake withdrawal to Coinbase Prime was its transaction (third-party trackers had linked it).",
    "Dec 7 2026: Forward said exchange deposits after fwdSOL redemptions were treasury management, not sales.",
  ],
};

const defiDev: Company = {
  id: "defi-development",
  shortName: "DFDV",
  name: "DeFi Development Corp.",
  ticker: "DFDV",
  exchange: "Nasdaq",
  cgEntityId: "defi-dev",
  cgSymbol: "DFDV.US",
  cik: "1805526",
  coverage: "watched",
  validators: [
    {
      name: "DeFi Dev Corp (NASDAQ: DFDV)",
      vote: "2iWXwF2Q5W6o7yntV2mkbxncB4rYHnX61y3NU8a8EFMJ",
      identity: "CQdLgwkmmHF8DE6t4sguXMTXWDxq3oLh3xfekDTmow12",
      confidence: "branded",
      source: { label: "Onchain validator info names DeFi Dev Corp (NASDAQ: DFDV)", url: "https://solanacompass.com/stake-pools/pyZMBjpWsVjKANAYK5mpNbKiws2krjRPZ2N2UYCSnbP" },
    },
  ],
  lsts: [
    {
      symbol: "dfdvSOL",
      mint: "sctmB7GPi5L2Q5G9tUSzXvhZ4YiDMEGcRov9KfArQpx",
      decimals: 9,
      pool: "pyZMBjpWsVjKANAYK5mpNbKiws2krjRPZ2N2UYCSnbP",
      poolProgram: SANCTUM_SPL,
      withdrawAuthority: "7cWNhDsHe1m36ttDkJVBgbee1hRFvPqWZT2iWaBAyYGW",
      reserve: "CqVtn1fw7LJQ2u8oNd2KktYy19tZmQFjnNb1pCgKb7bX",
      validatorList: "6rVhWZ2JnWd8L7Ar7mJTSBAvDSixpuNSiLYrMMnyDm3d",
      managerFeeAccount: "2bYnNsPqkJmxnE7VjtGLDZomN3KdnsuFFJ6QVFku7jEf",
      confidence: "branded",
      treasuryShare: "unknown_share",
      source: { label: "dfdvSOL stake pool (Solana Compass)", url: "https://solanacompass.com/stake-pools/pyZMBjpWsVjKANAYK5mpNbKiws2krjRPZ2N2UYCSnbP" },
      note: "Open to outside holders (about 331 on Dec 8 2026); DFDV's own share is not published.",
    },
  ],
  withdrawAuthorities: [
    {
      address: "7cWNhDsHe1m36ttDkJVBgbee1hRFvPqWZT2iWaBAyYGW",
      label: "dfdvSOL stake pool withdraw authority",
      confidence: "branded",
      source: { label: "Program-derived from the dfdvSOL pool (checked onchain)", url: "https://solscan.io/account/7cWNhDsHe1m36ttDkJVBgbee1hRFvPqWZT2iWaBAyYGW" },
    },
  ],
  kamino: [],
  loans: [
    {
      id: "dfdv-defi-financing",
      lender: "DeFi protocols (not named)",
      description: "Collateralized financing arrangements: SOL $189.9M, PYUSD $11.9M, other $24.2M",
      principalUsd: 225_900_000,
      asOf: "2026-09-30",
      collateralSol: null,
      collateralBasis: null,
      triggers: [],
      otherTriggers: ["No specified maturity date; repayable at the company's option. LTV and liquidation thresholds not disclosed."],
      source: { label: "DFDV 10-Q for the quarter ended Sep 30 2026", url: "https://www.sec.gov/Archives/edgar/data/1805526/000180552626000168/dfdv-20260930.htm", asOf: "2026-09-30" },
      quote: "No specified maturity date… repayable at our option",
      notes: ["Posted collateral was $225.9M at Sep 30 2026. The SOL term loans with 150% liquidation levels were repaid in Q3 2026."],
    },
  ],
  filingCalendar: {
    fiscalYearEnd: "12-31",
    quarterlyDays: 45,
    annualDays: 90,
    quarterlyForm: "10-Q",
    annualForm: "10-K",
    filerCategory: "non-accelerated filer, smaller reporting company, emerging growth company",
    source: { label: "DFDV 10-K for FY2025 (cover page)", url: "https://www.sec.gov/Archives/edgar/data/1805526/000180552626000006/dfdv-20251231.htm" },
  },
  latestDisclosure: {
    sol: 2_633_717,
    asOf: "2026-12-04",
    source: {
      label: "DFDV 8-K, Dec 7 2026 (SOL and SOL equivalents)",
      url: "https://www.sec.gov/Archives/edgar/data/1805526/000180552626000199/dfdv-20261207.htm",
      asOf: "2026-12-04",
    },
    note: "SOL and SOL equivalents, gross of SOL borrowings.",
  },
  tokenizedShares: [{ symbol: "DFDVx", issuer: "xStocks", mint: "Xs2yquAgsHByNzx68WJC55WHjHBvG9JsMB7CWjTLyPy", cgCoinId: "dfdv-xstock" }],
  notes: ["DeFi loan positions ($225.9M of collateralized financing at Sep 30 2026) are not published onchain."],
};

const solStrategies: Company = {
  id: "sol-strategies",
  shortName: "SOL Strategies",
  name: "SOL Strategies",
  ticker: "STKE",
  exchange: "Nasdaq / CSE (HODL)",
  cgEntityId: "sol-strategies",
  cgSymbol: "HODL.CN",
  cik: "1846839",
  coverage: "watched",
  validators: [
    {
      name: "SOL Strategies",
      vote: "punK4RDD3pFbcum79ACHatYPLLE1hr5UNnQVUGNfeyP",
      identity: "SSmBEooM7RkmyuXxuKgAhTvhQZ36Z3G2WsmLGJKoQLY",
      confidence: "branded",
      source: { label: "SOL Strategies proprietary validators", url: "https://support.solstrategies.io/validators/proprietary" },
    },
    {
      name: "Orangefin",
      vote: "oRAnGeU5h8h2UkvbfnE5cjXnnAa4rBoaxmS4kbFymSe",
      identity: "STKEsvUSpD38eDxkAJN6cENMYfjVxieajVpmVVkgd1t",
      confidence: "branded",
      source: { label: "SOL Strategies proprietary validators", url: "https://support.solstrategies.io/validators/proprietary" },
    },
    {
      name: "Cogent",
      vote: "CogentC52e7kktFfWHwsqSmr8LiS1yAtfqhHcftCPcBJ",
      identity: "Cogent51kHgGLHr7zpkpRjGYFXM57LgjHjDdqXd4ypdA",
      confidence: "branded",
      source: { label: "SOL Strategies proprietary validators", url: "https://support.solstrategies.io/validators/proprietary" },
    },
    {
      name: "Laine",
      vote: "GE6atKoWiQ2pt3zL7N13pjNHjdLVys8LinG8qeJLcAiL",
      identity: "LA1NEzryoih6CQW3gwQqJQffK2mKgnXcjSQZSRpM3wc",
      confidence: "branded",
      source: { label: "SOL Strategies proprietary validators", url: "https://support.solstrategies.io/validators/proprietary" },
    },
  ],
  lsts: [
    {
      symbol: "STKESOL",
      mint: "stke7uu3fXHsGqKVVjKnkmj65LRPVrqr4bLG2SJg7rh",
      decimals: 9,
      pool: "StKeDUdSu7jMSnPJ1MPqDnk3RdEwD2QbJaisHMebGhw",
      poolProgram: SPL_STAKE_POOL,
      withdrawAuthority: "5vzKiHVuZNx1XQWQZQEcuqKaq4nfDp6LhuSvowQK2ayd",
      reserve: "HHnQYTNjtrbuHgQhERpGQfgu11ngXEvyjiG9qb4ZvbNC",
      validatorList: "StkemQE9eEzPZViA52YwYQqZU5cnYLvVfvch4p4Lsez",
      managerFeeAccount: "83EkhGsprbJxJu4S6Tv16UPzR6sL2Kr86DfTJohZjbDX",
      confidence: "branded",
      treasuryShare: "unknown_share",
      source: { label: "SOL Strategies docs (STKESOL)", url: "https://app.solstrategies.io/docs" },
      note: "A staking product for outside holders; SOL Strategies' own share is not published.",
    },
  ],
  withdrawAuthorities: [
    {
      address: "5vzKiHVuZNx1XQWQZQEcuqKaq4nfDp6LhuSvowQK2ayd",
      label: "STKESOL stake pool withdraw authority",
      confidence: "branded",
      source: { label: "Program-derived from the STKESOL pool (checked onchain)", url: "https://solscan.io/account/5vzKiHVuZNx1XQWQZQEcuqKaq4nfDp6LhuSvowQK2ayd" },
      note: "Pool open to outside holders; stake under this authority is not all treasury.",
    },
  ],
  kamino: [
    {
      address: "2qEaRfGQW11DacNqrWtN5s3db7pzag9ZbmBckATZFujh",
      market: KAMINO_MAIN_MARKET,
      owner: "5UWjh6mWsfwcFfK3TLkXJtDQN1GeE2yvM9GL7QQgWbfN",
      confidence: "inferred",
      source: { label: "insolvent.so obligation timeline", url: "https://insolvent.so/obligations/2qEaRfGQW11DacNqrWtN5s3db7pzag9ZbmBckATZFujh" },
      note:
        "Not confirmed by the company. Signals: PYUSD and JitoSOL amounts matched the Dec 31 2025 6-K (53,911 JitoSOL, $4.2M PYUSD), and STKESOL was deposited on Jan 19 2026, the day before STKESOL's public launch.",
    },
  ],
  loans: [
    {
      id: "stke-kamino-dec",
      lender: "Kamino (onchain lending protocol)",
      description: "US$900,000 borrowed on Kamino against about 43,000 SOL to pay part of the Houdini note",
      principalUsd: 900_000,
      asOf: "2026-12-07",
      collateralSol: 43_000,
      collateralBasis: "disclosed",
      triggers: [{ kind: "liquidation", level: "hard", collateralRatio: 1 / 0.75, threshold: "LTV exceeds the liquidation threshold of 75%" }],
      otherTriggers: [],
      source: { label: "SOL Strategies 6-K Ex. 99.1 (Dec 7 2026)", url: "https://www.sec.gov/Archives/edgar/data/1846839/000106299326006414/exhibit99-1.htm", asOf: "2026-12-07" },
      extraSources: [
        { label: "SOL Strategies interim MD&A, Jun 30 2026 (75% liquidation threshold)", url: "https://www.sec.gov/Archives/edgar/data/1846839/000110465926097779/tm2622851d1_ex99-1.htm", asOf: "2026-06-30" },
      ],
      quote: "US$900,000 borrowed on Kamino… against approximately 43,000 SOL deposited as collateral",
      notes: [
        "The 75% threshold comes from the Jun 30 2026 filing; applying it to the Dec 7 borrowing is an assumption.",
        "On Jun 30 2026 the company had C$13,898,442 outstanding on Kamino against 252,851 SOL; whether that balance is still outstanding is not disclosed.",
      ],
    },
    {
      id: "stke-houdini",
      lender: "Houdini closing notes",
      description: "Remaining $2.875M of notes at 2.4%, payable in cash, SOL or shares",
      principalUsd: 2_875_000,
      asOf: "2026-12-07",
      collateralSol: null,
      collateralBasis: null,
      triggers: [],
      otherTriggers: ["Due Jan 4 2027"],
      source: { label: "SOL Strategies 6-K Ex. 99.1 (Dec 7 2026)", url: "https://www.sec.gov/Archives/edgar/data/1846839/000106299326006414/exhibit99-1.htm", asOf: "2026-12-07" },
      quote: null,
      notes: ["No security or SOL-price trigger disclosed."],
    },
  ],
  filingCalendar: {
    fiscalYearEnd: "09-30",
    quarterlyDays: 45,
    annualDays: 90,
    quarterlyForm: "6-K (interim financial statements and MD&A)",
    annualForm: "40-F (annual financial statements and MD&A)",
    filerCategory: "foreign private issuer filing on 40-F, emerging growth company",
    source: { label: "SOL Strategies 6-K: FY2026 financial statements due on or before Dec 29 2026", url: "https://www.sec.gov/Archives/edgar/data/1846839/000106299326005858/exhibit99-1.htm" },
  },
  latestDisclosure: {
    sol: 440_600,
    asOf: "2026-12-05",
    source: { label: "SOL Strategies release (newsfile)", url: "https://newsfilecorp.com/release/327495/", asOf: "2026-12-05" },
  },
  tokenizedShares: [],
  notes: ["Stake delegated to its validators is mostly third-party stake, not treasury."],
};

const solanaCompany: Company = {
  id: "solana-company",
  shortName: "Solana Company",
  name: "Solana Company",
  ticker: "HSDT",
  exchange: "Nasdaq",
  cgEntityId: "solana-company",
  cgSymbol: "HSDT.US",
  cik: "1610853",
  coverage: "watched",
  validators: [
    {
      name: "SOL Prime Validator",
      vote: "hsdtGUwm6TeePfXWgHqLpiLEijvnz177fxHf61BfsLT",
      identity: "HSDTxfgrqY8ZK88Q5Fx2DdX7zxMDqXgxJKgErTBSLoQJ",
      confidence: "branded",
      source: { label: "Solana Beach validator page (website solanacompany.co)", url: "https://solanabeach.io/validator/hsdtGUwm6TeePfXWgHqLpiLEijvnz177fxHf61BfsLT" },
      note: "Most delegated stake is external (the 10-Q says outside parties delegated about 1M SOL).",
    },
  ],
  lsts: [],
  withdrawAuthorities: [],
  kamino: [],
  loans: [
    {
      id: "hsdt-maple",
      lender: "Maple International Operations SPC (Secured Loan Segregated Portfolio 1)",
      description: "Master loan agreement signed Nov 11 2026 by the subsidiary Marvel Operations Corp",
      principalUsd: null,
      asOf: "2026-11-11",
      collateralSol: null,
      collateralBasis: null,
      triggers: [],
      otherTriggers: ["Margin maintenance requirements and liquidation levels apply; levels not disclosed"],
      source: { label: "Solana Company 10-Q for the quarter ended Sep 30 2026", url: "https://www.sec.gov/Archives/edgar/data/1610853/000161085326000017/hsdt-20260930.htm", asOf: "2026-11-11" },
      extraSources: [{ label: "Maple master loan agreement (exhibit)", url: "https://www.sec.gov/Archives/edgar/data/1610853/000161085326000017/hsdt_mioxspcxmlaxconformed.htm" }],
      quote: "subject to margin maintenance requirements and liquidation levels… including the right to immediately liquidate collateral",
      notes: ["Principal drawn, collateral and trigger levels are not disclosed."],
    },
    {
      id: "hsdt-isda",
      lender: "OTC SOL options counterparty (ISDA)",
      description: "SOL pledged as collateral for OTC SOL options",
      principalUsd: null,
      asOf: "2026-09-30",
      collateralSol: 123_108,
      collateralBasis: "disclosed",
      triggers: [],
      otherTriggers: ["A single-day decline of 25% or more in the net equity of the subsidiary"],
      source: { label: "Solana Company 10-Q for the quarter ended Sep 30 2026", url: "https://www.sec.gov/Archives/edgar/data/1610853/000161085326000017/hsdt-20260930.htm", asOf: "2026-09-30" },
      quote: "123,108 SOL (the 'Pledged SOL')",
      notes: ["Written puts on 390,000 SOL (strikes $103.80–116.80) matured Nov 13 2026."],
    },
    {
      id: "hsdt-rdo-puts",
      lender: "April 2026 registered direct offering investors",
      description: "Put options on 3,076,922 shares: repurchase at the offering price plus 7.0% a year",
      principalUsd: 8_200_000,
      asOf: "2026-09-30",
      collateralSol: null,
      collateralBasis: null,
      triggers: [],
      otherTriggers: [
        "12- and 18-month anniversaries of the Apr 29 2026 closing",
        "Net debt to total capitalization above 30%",
        "Delisting notice or trading halt",
      ],
      source: { label: "Solana Company 10-Q for the quarter ended Sep 30 2026", url: "https://www.sec.gov/Archives/edgar/data/1610853/000161085326000017/hsdt-20260930.htm", asOf: "2026-09-30" },
      quote: "net debt to total capitalization ratio to remain at or below 30%",
      notes: ["No SOL-price trigger."],
    },
  ],
  filingCalendar: {
    fiscalYearEnd: "12-31",
    quarterlyDays: 45,
    annualDays: 90,
    quarterlyForm: "10-Q",
    annualForm: "10-K",
    filerCategory: "non-accelerated filer, smaller reporting company",
    source: { label: "Solana Company 10-K for FY2025 (cover page)", url: "https://www.sec.gov/Archives/edgar/data/1610853/000110465926037194/hsdt-20251231x10k.htm" },
  },
  latestDisclosure: {
    sol: 2_129_099,
    asOf: "2026-09-30",
    source: { label: "Solana Company 10-Q for the quarter ended Sep 30 2026", url: "https://www.sec.gov/Archives/edgar/data/1610853/000161085326000017/hsdt-20260930.htm", asOf: "2026-09-30" },
    note: "Direct holdings; total exposure 2,441,560 SOL.",
  },
  tokenizedShares: [{ symbol: "HSDTx", issuer: "xStocks", mint: "XsicTFC7G68d74FaYDctWggkKDgkMx8LpNoFNr81TrF", cgCoinId: "helius-medical-technologies-xstock" }],
  notes: ["Treasury sits with custodians (Anchorage and others); those addresses are not published."],
};

const upexi: Company = {
  id: "upexi",
  shortName: "Upexi",
  name: "Upexi",
  ticker: "UPXI",
  exchange: "Nasdaq",
  cgEntityId: "upexi",
  cgSymbol: "UPXI.US",
  cik: "1775194",
  coverage: "reported_only",
  validators: [],
  lsts: [],
  withdrawAuthorities: [],
  kamino: [],
  loans: [
    {
      id: "upexi-bitgo",
      lender: "BitGo Prime",
      description: "$57.3M loan at 7.5%, callable on 30 days' notice",
      principalUsd: 57_295_723,
      asOf: "2026-09-30",
      collateralSol: null,
      collateralBasis: null,
      triggers: [
        { kind: "margin_call", level: "soft", collateralRatio: 1.5, threshold: "Margin Call Level: 150%" },
        { kind: "liquidation", level: "hard", collateralRatio: 1.15, threshold: "Liquidation Level: 115%" },
      ],
      otherTriggers: ["BitGo may demand repayment upon 30 days' notice"],
      source: { label: "Upexi BitGo loan confirmation (Sep 9 2026)", url: "https://www.sec.gov/Archives/edgar/data/1775194/000147793226006820/upxi_ex1043.htm", asOf: "2026-09-30" },
      extraSources: [{ label: "Upexi 8-K (BitGo loan)", url: "https://www.sec.gov/Archives/edgar/data/1775194/000147793226005580/upxi_8k.htm" }],
      quote: "Collateral Level: 200%… Margin Call Level: 150%… Margin Recall Level: 300%… Liquidation Level: 115%",
      notes: [
        "Collateral may be locked SOL, SOL, USDC or USD; the amount pledged is not disclosed, so no trigger price can be set.",
        "If every one of its 2,360,265 SOL were collateral, the margin call would sit at $36.41 and liquidation at $27.92; a smaller pledge means higher prices.",
        "Third-party estimate (Kairos Research, before a reported November sale): margin call near $67.",
      ],
    },
  ],
  filingCalendar: {
    fiscalYearEnd: "06-30",
    quarterlyDays: 45,
    annualDays: 90,
    quarterlyForm: "10-Q",
    annualForm: "10-K",
    filerCategory: "non-accelerated filer, smaller reporting company",
    source: { label: "Upexi 10-K for FY2026 (cover page)", url: "https://www.sec.gov/Archives/edgar/data/1775194/000147793226005668/upxi_10k.htm" },
  },
  latestDisclosure: {
    sol: 2_360_265,
    asOf: "2026-11-10",
    source: { label: "Upexi Q1 FY27 release (8-K Ex. 99.1)", url: "https://ir.upexi.com/sec-filings/all-sec-filings/content/0001477932-26-006882/upxi_ex991.htm", asOf: "2026-11-10" },
  },
  tokenizedShares: [],
  notes: ["10-K: \"We do not self-custody\". No company-published onchain accounts."],
};

/** CoinGecko-listed SOL holders without company-published onchain accounts. */
function reportedOnly(id: string, name: string, ticker: string, cgEntityId: string, cgSymbol: string, cik: string | null, notes: string[] = []): Company {
  return {
    id, name, shortName: name.split(" (")[0]!, ticker, exchange: cgSymbol.split(".")[1] ?? "", cgEntityId, cgSymbol, cik,
    coverage: "reported_only",
    validators: [], lsts: [], withdrawAuthorities: [], kamino: [], loans: [],
    filingCalendar: null, latestDisclosure: null, tokenizedShares: [], notes,
  };
}

export const COMPANIES: readonly Company[] = [
  forward,
  defiDev,
  solStrategies,
  solanaCompany,
  upexi,
  reportedOnly("galaxy", "Galaxy Digital", "GLXY", "galaxy-digital-holdings-ltd", "GLXY.US", null, ["Operating business; SOL is not its main treasury asset."]),
  reportedOnly("yueda", "Yueda Digital Holding", "YDKG", "yueda-digital-holding", "YDKG.US", null),
  reportedOnly("phoenix", "Phoenix Group", "PHX", "phoenix-group-plc", "PHX.AD", null),
  reportedOnly("bitgo", "BitGo", "BTGO", "bitgo-holdings", "BTGO.US", null, ["Operating business."]),
  reportedOnly("kidz", "KIDZ (formerly Classover)", "KIDZ", "classover-holdings", "KIDZ.US", null),
  reportedOnly("skyai", "SkyAI (formerly Sharps Technology)", "SKYA", "sharps-technology", "SKYA.US", "1737995", [
    "CoinGecko records a sale of its whole SOL position on 2026-10-19.",
  ]),
];

/** "Forward's", "SOL Strategies'". */
export function possessive(name: string): string {
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}

export function companyById(id: string): Company | undefined {
  return COMPANIES.find((c) => c.id === id);
}


/** Every withdraw authority tied to a company, with its confidence. */
export function linkedWithdrawers(c: Company): Map<string, WithdrawAuthority> {
  const m = new Map<string, WithdrawAuthority>();
  for (const w of c.withdrawAuthorities) m.set(w.address, w);
  return m;
}
