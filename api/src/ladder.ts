import type { Company, Confidence, Loan, Source } from "./companies.ts";
import type { ObligationHealth } from "./chain/kamino.ts";

/** One price trigger on one pool of collateral. Legs with the same group share collateral. */
export interface LadderLeg {
  companyId: string;
  group: string;
  label: string;
  kind: string;
  level: "soft" | "hard";
  triggerPriceUsd: number;
  /** SOL (or SOL-equivalent) collateral exposed when the trigger fires. */
  sol: number;
  basis: "computed_from_filing" | "live_onchain";
  confidence: Confidence;
  source: Source;
  computation: string;
  assumptions: string[];
  /** True when the price rests on an assumption rather than disclosed inputs alone. */
  assumptionBased: boolean;
}

export interface Undisclosed {
  companyId: string;
  loanId: string;
  lender: string;
  principalUsd: number | null;
  reason: string;
  otherTriggers: string[];
  notes: string[];
  source: Source;
}

export const DEFAULT_GRID = Array.from({ length: 37 }, (_, i) => 20 + i * 5);

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** SOL price at which collateral value / loan falls to `ratio`. */
export function triggerPrice(principalUsd: number, collateralRatio: number, collateralSol: number): number {
  return (principalUsd * collateralRatio) / collateralSol;
}

export function legsFromLoan(companyId: string, loan: Loan): LadderLeg[] {
  if (loan.principalUsd === null || loan.collateralSol === null || loan.collateralSol <= 0) return [];
  const assumptions = [...(loan.collateralComputation && loan.collateralBasis === "computed" ? [loan.collateralComputation] : []), ...loan.notes.filter((n) => /assum|stale/i.test(n))];
  return loan.triggers.map((t) => {
    const price = triggerPrice(loan.principalUsd!, t.collateralRatio, loan.collateralSol!);
    return {
      companyId,
      group: loan.id,
      label: `${loan.lender}: ${t.threshold}`,
      kind: t.kind,
      level: t.level,
      triggerPriceUsd: price,
      sol: loan.collateralSol!,
      basis: "computed_from_filing",
      // Filing figures are published by the company, but a computed price is only as good as its inputs.
      confidence: loan.collateralBasis === "computed" ? "inferred" : "published",
      source: loan.source,
      computation: `${usd(loan.principalUsd!)} x ${(t.collateralRatio * 100).toFixed(1)}% / ${Math.round(loan.collateralSol!).toLocaleString("en-US")} SOL = $${price.toFixed(2)}`,
      assumptions,
      assumptionBased: assumptions.length > 0,
    };
  });
}

export function legFromKamino(companyId: string, h: ObligationHealth, confidence: Confidence, source: Source): LadderLeg | null {
  if (h.liquidationPriceUsd === null || h.collateralSol <= 0) return null;
  return {
    companyId,
    group: `kamino:${h.address}`,
    label: `Kamino obligation ${h.address.slice(0, 4)}…${h.address.slice(-4)}: liquidation LTV ${(h.liquidationLtv * 100).toFixed(1)}%`,
    kind: "liquidation",
    level: "hard",
    triggerPriceUsd: h.liquidationPriceUsd,
    sol: h.collateralSol,
    basis: "live_onchain",
    confidence,
    source,
    computation: `debt ${usd(h.debtValueUsd)} / (${Math.round(h.collateralSol).toLocaleString("en-US")} SOL x ${(h.liquidationLtv * 100).toFixed(1)}%) = $${h.liquidationPriceUsd.toFixed(2)}`,
    assumptions: h.notes,
    assumptionBased: false,
  };
}

/** Loans that carry SOL risk but cannot be placed on the ladder, with the reason. */
export function undisclosedLoans(companies: readonly Company[]): Undisclosed[] {
  const out: Undisclosed[] = [];
  for (const c of companies) {
    for (const l of c.loans) {
      if (legsFromLoan(c.id, l).length > 0) continue;
      const reason =
        l.triggers.length === 0
          ? "no SOL-price trigger disclosed"
          : l.collateralSol === null
            ? "trigger ratios disclosed, collateral amount not disclosed"
            : "loan amount not disclosed";
      out.push({ companyId: c.id, loanId: l.id, lender: l.lender, principalUsd: l.principalUsd, reason, otherTriggers: l.otherTriggers, notes: l.notes, source: l.source });
    }
  }
  return out;
}

export interface LadderRow {
  priceUsd: number;
  /** SOL a lender may sell (hard triggers crossed). */
  hardSol: number;
  /** SOL under margin call only (company can still cure). */
  softSol: number;
  totalSol: number;
  /** Same total without legs whose link or inputs are inferred. */
  totalExcludingInferredSol: number;
  byCompany: Record<string, { hardSol: number; softSol: number; totalSol: number }>;
}

/**
 * SOL that becomes sellable at a SOL price: for each collateral group, the
 * whole collateral counts as "hard" once any hard trigger is at or above the
 * price, else as "soft" once any margin-call trigger is. Groups never double count.
 */
export function ladderRow(legs: LadderLeg[], priceUsd: number): LadderRow {
  const groups = new Map<string, LadderLeg[]>();
  for (const l of legs) groups.set(l.group, [...(groups.get(l.group) ?? []), l]);
  const row: LadderRow = { priceUsd, hardSol: 0, softSol: 0, totalSol: 0, totalExcludingInferredSol: 0, byCompany: {} };
  for (const g of groups.values()) {
    const crossed = g.filter((l) => priceUsd <= l.triggerPriceUsd);
    if (crossed.length === 0) continue;
    const hard = crossed.some((l) => l.level === "hard");
    const sol = Math.max(...g.map((l) => l.sol));
    const c = (row.byCompany[g[0]!.companyId] ??= { hardSol: 0, softSol: 0, totalSol: 0 });
    if (hard) {
      row.hardSol += sol;
      c.hardSol += sol;
    } else {
      row.softSol += sol;
      c.softSol += sol;
    }
    c.totalSol += sol;
    row.totalSol += sol;
    if (!g.some((l) => l.confidence === "inferred")) row.totalExcludingInferredSol += sol;
  }
  return row;
}

export function ladder(legs: LadderLeg[], grid: number[] = DEFAULT_GRID): LadderRow[] {
  return grid.map((p) => ladderRow(legs, p));
}

/** Legs ordered from the highest trigger price down: the first ones to bite as SOL falls. */
export function legsByPrice(legs: LadderLeg[]): LadderLeg[] {
  return [...legs].sort((a, b) => b.triggerPriceUsd - a.triggerPriceUsd);
}
