import type { Company, Confidence } from "./companies.ts";
import { kaminoObligation, type ObligationHealth } from "./chain/kamino.ts";
import type { Rpc } from "./chain/rpc.ts";
import { groupStake, parseStakeAccounts, type StakeAccountView, type StakeBuckets, type WithdrawerGroup } from "./chain/stake.ts";
import { lstSupply, stakePool, type StakePoolView } from "./chain/stakepool.ts";

/** Smallest stake account kept at account level in a snapshot (smaller ones only count in totals). */
export const KEEP_ACCOUNT_MIN_SOL = 1_000;

export interface LinkedStake extends StakeBuckets {
  withdrawer: string;
  label: string;
  confidence: Confidence;
  total: number;
  accounts: number;
}

export interface ValidatorSnapshot {
  name: string;
  vote: string;
  confidence: Confidence;
  accounts: number;
  totals: StakeBuckets;
  linked: LinkedStake[];
  /** Largest delegators with no company link. */
  topUnattributed: WithdrawerGroup[];
  stakeAccounts: StakeAccountView[];
}

export interface LstSnapshot {
  symbol: string;
  mint: string;
  confidence: Confidence;
  treasuryShare: "whole" | "unknown_share";
  supply: number;
  supplyRaw: string;
  pool: StakePoolView | null;
}

export interface KaminoSnapshot extends ObligationHealth {
  confidence: Confidence;
}

export interface CompanySnapshot {
  companyId: string;
  at: string;
  epoch: number;
  slot: number;
  validators: ValidatorSnapshot[];
  lsts: LstSnapshot[];
  kamino: KaminoSnapshot[];
  errors: string[];
}

/** Builds the validator part of a snapshot from raw stake accounts. */
export function validatorSnapshot(company: Company, vote: string, rawAccounts: unknown[], epoch: number): ValidatorSnapshot {
  const v = company.validators.find((x) => x.vote === vote);
  if (!v) throw new Error(`${vote} is not a ${company.id} validator`);
  const grouped = groupStake(vote, parseStakeAccounts(rawAccounts), epoch);
  const links = new Map(company.withdrawAuthorities.map((w) => [w.address, w]));
  const linked: LinkedStake[] = [];
  const unattributed: WithdrawerGroup[] = [];
  for (const g of grouped.byWithdrawer) {
    const w = links.get(g.withdrawer);
    if (w) linked.push({ ...g, label: w.label, confidence: w.confidence });
    else unattributed.push(g);
  }
  return {
    name: v.name,
    vote,
    confidence: v.confidence,
    accounts: grouped.accounts,
    totals: grouped.totals,
    linked,
    topUnattributed: unattributed.slice(0, 10),
    stakeAccounts: grouped.stakeAccounts.filter((a) => a.sol >= KEEP_ACCOUNT_MIN_SOL || links.has(a.withdrawer)),
  };
}

/** Reads every company-linked account on chain. Failures of one reader are recorded, not thrown. */
export async function takeSnapshot(rpc: Rpc, company: Company, ctx: { epoch: number; slot: number; at: string }): Promise<CompanySnapshot> {
  const snap: CompanySnapshot = { companyId: company.id, at: ctx.at, epoch: ctx.epoch, slot: ctx.slot, validators: [], lsts: [], kamino: [], errors: [] };
  for (const v of company.validators) {
    try {
      const raw = await rpc.getStakeAccountsByVoter(v.vote);
      snap.validators.push(validatorSnapshot(company, v.vote, raw, ctx.epoch));
    } catch (e) {
      snap.errors.push(`validator ${v.vote}: ${(e as Error).message}`);
    }
  }
  for (const l of company.lsts) {
    try {
      const s = await lstSupply(rpc, l.mint);
      const pool = l.pool ? await stakePool(rpc, l.pool, l.decimals) : null;
      snap.lsts.push({ symbol: l.symbol, mint: l.mint, confidence: l.confidence, treasuryShare: l.treasuryShare, supply: s.supply, supplyRaw: s.raw, pool });
    } catch (e) {
      snap.errors.push(`lst ${l.symbol}: ${(e as Error).message}`);
    }
  }
  for (const k of company.kamino) {
    try {
      const h = await kaminoObligation(rpc, k.address);
      snap.kamino.push({ ...h, confidence: k.confidence });
    } catch (e) {
      snap.errors.push(`kamino ${k.address}: ${(e as Error).message}`);
    }
  }
  return snap;
}

export interface MetricRow {
  metric: string;
  account: string;
  value: number;
  confidence: Confidence | null;
}

/** Flattens a snapshot into (metric, account, value, confidence) rows for time-series queries. */
export function flattenSnapshot(s: CompanySnapshot): MetricRow[] {
  const rows: MetricRow[] = [];
  for (const v of s.validators) {
    for (const k of ["active", "activating", "deactivating", "inactive"] as const) {
      rows.push({ metric: `validator_${k}_sol`, account: v.vote, value: v.totals[k], confidence: v.confidence });
    }
    for (const l of v.linked) {
      for (const k of ["active", "activating", "deactivating", "inactive"] as const) {
        rows.push({ metric: `linked_${k}_sol`, account: `${v.vote}:${l.withdrawer}`, value: l[k], confidence: l.confidence });
      }
    }
  }
  for (const l of s.lsts) {
    rows.push({ metric: "lst_supply", account: l.mint, value: l.supply, confidence: l.confidence });
    if (l.pool) {
      rows.push({ metric: "lst_pool_sol", account: l.pool.address, value: l.pool.totalSol, confidence: l.confidence });
      rows.push({ metric: "lst_rate", account: l.pool.address, value: l.pool.rate, confidence: l.confidence });
    }
  }
  for (const k of s.kamino) {
    rows.push({ metric: "kamino_collateral_sol", account: k.address, value: k.collateralSol, confidence: k.confidence });
    rows.push({ metric: "kamino_debt_usd", account: k.address, value: k.debtValueUsd, confidence: k.confidence });
    rows.push({ metric: "kamino_ltv", account: k.address, value: k.ltv, confidence: k.confidence });
    rows.push({ metric: "kamino_liquidation_ltv", account: k.address, value: k.liquidationLtv, confidence: k.confidence });
    if (k.liquidationPriceUsd !== null) rows.push({ metric: "kamino_liquidation_price_usd", account: k.address, value: k.liquidationPriceUsd, confidence: k.confidence });
  }
  return rows;
}
