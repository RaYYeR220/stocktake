import { CONFIDENCE_LABEL, type Company, type Confidence, type Disclosure, type Source } from "./companies.ts";
import type { Receipt } from "./cg/client.ts";
import type { CgEntity, CgTx } from "./cg/parse.ts";
import type { CompanySnapshot } from "./snapshot.ts";
import { accountUrl, fmtPct, fmtSol } from "./util.ts";

export interface CgReported {
  sol: number;
  /** Date of CoinGecko's latest transaction for the entity (its as-of). */
  asOf: string | null;
  sourceUrl: string | null;
  receipt: Receipt | null;
}

export interface ObservedItem {
  kind: "lst_pool" | "stake" | "kamino_collateral";
  label: string;
  account: string;
  url: string;
  sol: number;
  confidence: Confidence;
  confidenceLabel: string;
  /** False when the account mixes outside money (an open LST pool) so it cannot count as treasury. */
  countsTowardTreasury: boolean;
  note?: string;
}

export interface Reconciliation {
  companyId: string;
  name: string;
  ticker: string;
  coverage: Company["coverage"];
  reported: {
    coingecko: CgReported | null;
    filing: Disclosure | null;
    latest: { sol: number; asOf: string | null; from: "coingecko" | "filing"; sourceUrl: string | null } | null;
  };
  observed: {
    at: string | null;
    epoch: number | null;
    items: ObservedItem[];
    byConfidence: Record<Confidence, number>;
    /** Published + company-branded accounts that hold treasury only. */
    verifiableSol: number;
    /** Everything tied to the company at any confidence, including open pools at full size. */
    upperBoundSol: number;
  };
  verifiablePct: number | null;
  upperBoundPct: number | null;
  deltaSinceDisclosure: DeltaSinceDisclosure | null;
  context: Array<{ validator: string; vote: string; activeSol: number; activatingSol: number; deactivatingSol: number; linkedSol: number; accounts: number }>;
  sentences: string[];
}

export interface DeltaSinceDisclosure {
  disclosureDate: string;
  observedThen: number;
  observedNow: number;
  delta: number;
  basis: string;
}

const emptyTiers = (): Record<Confidence, number> => ({ published: 0, branded: 0, third_party: 0, inferred: 0 });

/** Everything onchain tied to a company in one snapshot, without double counting pool stake. */
export function observedItems(company: Company, snap: CompanySnapshot): ObservedItem[] {
  const items: ObservedItem[] = [];
  const poolAuthorities = new Set(company.lsts.map((l) => l.withdrawAuthority).filter((x): x is string => !!x));
  for (const l of snap.lsts) {
    const reg = company.lsts.find((x) => x.mint === l.mint);
    const sol = l.pool ? l.pool.totalSol : l.supply;
    items.push({
      kind: "lst_pool",
      label: `${l.symbol} stake pool (${Math.round(l.supply).toLocaleString("en-US")} ${l.symbol} at ${l.pool ? l.pool.rate.toFixed(4) : "?"} SOL each)`,
      account: l.pool?.address ?? l.mint,
      url: accountUrl(l.pool?.address ?? l.mint),
      sol,
      confidence: l.confidence,
      confidenceLabel: CONFIDENCE_LABEL[l.confidence],
      countsTowardTreasury: l.treasuryShare === "whole",
      note: reg?.note,
    });
  }
  // Stake under linked withdraw authorities, except pool authorities (already inside the pool's total).
  const byWithdrawer = new Map<string, { sol: number; label: string; confidence: Confidence }>();
  for (const v of snap.validators) {
    for (const g of v.linked) {
      if (poolAuthorities.has(g.withdrawer)) continue;
      const e = byWithdrawer.get(g.withdrawer) ?? { sol: 0, label: g.label, confidence: g.confidence };
      e.sol += g.total;
      byWithdrawer.set(g.withdrawer, e);
    }
  }
  for (const [w, e] of byWithdrawer) {
    items.push({
      kind: "stake",
      label: e.label,
      account: w,
      url: accountUrl(w),
      sol: e.sol,
      confidence: e.confidence,
      confidenceLabel: CONFIDENCE_LABEL[e.confidence],
      countsTowardTreasury: true,
    });
  }
  for (const k of snap.kamino) {
    items.push({
      kind: "kamino_collateral",
      label: `Kamino obligation collateral (debt $${(k.debtValueUsd / 1e6).toFixed(2)}M, LTV ${fmtPct(k.ltv)})`,
      account: k.address,
      url: accountUrl(k.address),
      sol: k.collateralSol,
      confidence: k.confidence,
      confidenceLabel: CONFIDENCE_LABEL[k.confidence],
      countsTowardTreasury: true,
      note: company.kamino.find((x) => x.address === k.address)?.note,
    });
  }
  return items;
}

function latestReported(cg: CgReported | null, filing: Disclosure | null): Reconciliation["reported"]["latest"] {
  if (!cg && !filing) return null;
  // The primary source wins when it is as new as CoinGecko or carries the same figure.
  if (filing && (!cg || !cg.asOf || filing.asOf >= cg.asOf.slice(0, 10) || Math.round(cg.sol) === Math.round(filing.sol))) {
    return { sol: filing.sol, asOf: filing.asOf, from: "filing", sourceUrl: filing.source.url };
  }
  return { sol: cg!.sol, asOf: cg!.asOf, from: "coingecko", sourceUrl: cg!.sourceUrl };
}

export function cgReported(entity: CgEntity | null, txs: CgTx[], receipt: Receipt | null): CgReported | null {
  if (!entity) return null;
  const last = txs[0];
  return { sol: entity.sol, asOf: last ? last.at.slice(0, 10) : null, sourceUrl: last?.sourceUrl ?? null, receipt };
}

export interface ReconcileInput {
  company: Company;
  cg: CgReported | null;
  snapshot: CompanySnapshot | null;
  /** Verifiable SOL observed at the disclosure date, when history allows it. */
  observedAtDisclosure?: { sol: number; basis: string } | null;
}

export function reconcile({ company, cg, snapshot, observedAtDisclosure }: ReconcileInput): Reconciliation {
  const filing = company.latestDisclosure;
  const latest = latestReported(cg, filing);
  const items = snapshot ? observedItems(company, snapshot) : [];
  const byConfidence = emptyTiers();
  let verifiableSol = 0;
  let upperBoundSol = 0;
  for (const i of items) {
    upperBoundSol += i.sol;
    if (i.countsTowardTreasury) byConfidence[i.confidence] += i.sol;
    if (i.countsTowardTreasury && (i.confidence === "published" || i.confidence === "branded")) verifiableSol += i.sol;
  }
  const reportedSol = latest?.sol ?? null;
  const pct = (x: number) => (reportedSol && reportedSol > 0 ? Math.min(1, x / reportedSol) : null);

  let delta: DeltaSinceDisclosure | null = null;
  if (filing && snapshot && observedAtDisclosure) {
    delta = {
      disclosureDate: filing.asOf,
      observedThen: observedAtDisclosure.sol,
      observedNow: verifiableSol,
      delta: verifiableSol - observedAtDisclosure.sol,
      basis: observedAtDisclosure.basis,
    };
  }

  const sentences: string[] = [];
  if (latest) {
    sentences.push(
      `${company.shortName} last reported ${fmtSol(latest.sol)} (${latest.from === "filing" ? "filing" : "CoinGecko"}, as of ${latest.asOf ?? "unknown date"}).`,
    );
  }
  if (snapshot) {
    if (verifiableSol > 0 && reportedSol) {
      sentences.push(`${fmtSol(verifiableSol)} (${fmtPct(Math.min(1, verifiableSol / reportedSol))}) sits at company-published or company-branded accounts that hold treasury only.`);
    } else if (company.coverage === "watched") {
      sentences.push(`None of the reported SOL can be matched to an account that holds ${possessiveName(company)} treasury only.`);
    } else {
      sentences.push(`${company.shortName} has published no onchain accounts; only its filings and CoinGecko can be checked.`);
    }
  }
  if (delta) {
    const dir = delta.delta >= 0 ? "more" : "less";
    sentences.push(`Since the ${delta.disclosureDate} disclosure, company-branded accounts show ${fmtSol(Math.abs(delta.delta))} ${dir} (${delta.basis}).`);
  }

  return {
    companyId: company.id,
    name: company.name,
    ticker: company.ticker,
    coverage: company.coverage,
    reported: { coingecko: cg, filing, latest },
    observed: { at: snapshot?.at ?? null, epoch: snapshot?.epoch ?? null, items, byConfidence, verifiableSol, upperBoundSol },
    verifiablePct: snapshot ? pct(verifiableSol) : null,
    upperBoundPct: snapshot ? pct(upperBoundSol) : null,
    deltaSinceDisclosure: delta,
    context: (snapshot?.validators ?? []).map((v) => ({
      validator: v.name,
      vote: v.vote,
      activeSol: v.totals.active,
      activatingSol: v.totals.activating,
      deactivatingSol: v.totals.deactivating,
      linkedSol: v.linked.reduce((s, l) => s + l.total, 0),
      accounts: v.accounts,
    })),
    sentences,
  };
}

function possessiveName(c: Company): string {
  return c.shortName.endsWith("s") ? `${c.shortName}'` : `${c.shortName}'s`;
}

export interface Correction {
  companyId: string;
  kind: "holdings_vs_filing" | "holdings_vs_chain";
  coingecko: { sol: number; asOf: string | null; sourceUrl: string | null; receiptId: string | null };
  other: { sol: number; asOf: string | null; label: string; url: string | null };
  diffPct: number;
  sentence: string;
}

export const CORRECTION_THRESHOLD = 0.05;

/** CoinGecko holdings that disagree by more than 5% with a newer filing, or sit below what company-branded accounts already show. */
export function corrections(company: Company, cg: CgReported | null, rec: Reconciliation | null): Correction[] {
  const out: Correction[] = [];
  if (!cg) return out;
  const f = company.latestDisclosure;
  const cgRef = { sol: cg.sol, asOf: cg.asOf, sourceUrl: cg.sourceUrl, receiptId: cg.receipt?.id ?? null };
  if (f && (!cg.asOf || f.asOf >= cg.asOf) && f.sol > 0) {
    const diff = (cg.sol - f.sol) / f.sol;
    if (Math.abs(diff) > CORRECTION_THRESHOLD) {
      out.push({
        companyId: company.id,
        kind: "holdings_vs_filing",
        coingecko: cgRef,
        other: { sol: f.sol, asOf: f.asOf, label: f.source.label, url: f.source.url },
        diffPct: diff,
        sentence:
          `CoinGecko lists ${fmtSol(cg.sol)} for ${company.shortName} (latest entry ${cg.asOf ?? "undated"}); ` +
          `its ${f.asOf} disclosure says ${fmtSol(f.sol)}, ${fmtPct(Math.abs(diff))} ${diff > 0 ? "lower" : "higher"}.`,
      });
    }
  }
  if (rec && rec.observed.verifiableSol > cg.sol * (1 + CORRECTION_THRESHOLD)) {
    const diff = (cg.sol - rec.observed.verifiableSol) / rec.observed.verifiableSol;
    out.push({
      companyId: company.id,
      kind: "holdings_vs_chain",
      coingecko: cgRef,
      other: { sol: rec.observed.verifiableSol, asOf: rec.observed.at, label: "company-branded accounts onchain", url: null },
      diffPct: diff,
      sentence: `CoinGecko lists ${fmtSol(cg.sol)} for ${company.shortName}, but company-branded accounts already hold ${fmtSol(rec.observed.verifiableSol)} onchain.`,
    });
  }
  return out;
}

export type { Source };
