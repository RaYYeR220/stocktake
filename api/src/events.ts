import { CONFIDENCE_LABEL, CONFIDENCE_RANK, possessive, type Company, type Confidence, type Source } from "./companies.ts";
import { nextFilingDeadline, type FilingDeadline } from "./filings.ts";
import type { StakeAccountView } from "./chain/stake.ts";
import type { CompanySnapshot, KaminoSnapshot } from "./snapshot.ts";
import { accountUrl, fmtPct, fmtSol, fmtUsd, sha256Hex, shortAddr, txUrl } from "./util.ts";

export const THRESHOLDS = {
  deactivationSol: 50_000,
  lstSupplyChange: 0.05,
  lstWindowMs: 24 * 3_600_000,
  newStakeAccountSol: 100_000,
  kaminoHealth: 0.95,
} as const;

export type EventKind = "stake_deactivation" | "new_stake_account" | "lst_supply_change" | "kamino_near_liquidation";

export interface EventAccount {
  address: string;
  role: string;
  url: string;
  confidence: Confidence | null;
}

export interface StEvent {
  id: string;
  kind: EventKind;
  companyId: string;
  at: string;
  epoch: number | null;
  sentence: string;
  amounts: Record<string, number | null>;
  accounts: EventAccount[];
  /** How strongly the accounts involved are tied to the company. */
  confidence: Confidence;
  confidenceLabel: string;
  nextFiling: FilingDeadline | null;
  sources: Source[];
}

const eventId = (...parts: Array<string | number>) => sha256Hex(parts.join("|")).slice(0, 20);

function weakest(cs: Confidence[]): Confidence {
  return cs.reduce((a, b) => (CONFIDENCE_RANK[b] < CONFIDENCE_RANK[a] ? b : a), "published" as Confidence);
}

function filingFor(company: Company, atMs: number): FilingDeadline | null {
  return company.filingCalendar ? nextFilingDeadline(company.filingCalendar, atMs) : null;
}

function base(company: Company, kind: EventKind, at: string, confidence: Confidence, sources: Source[]) {
  return {
    kind,
    companyId: company.id,
    at,
    confidence,
    confidenceLabel: CONFIDENCE_LABEL[confidence],
    nextFiling: filingFor(company, Date.parse(at)),
    sources,
  };
}

function filingClause(f: FilingDeadline | null): string {
  return f ? ` Next mandatory filing (${f.form}) due in ${f.daysUntil} days.` : "";
}

/**
 * Stake on a company validator that started deactivating since the previous
 * snapshot, from withdraw authorities tied to the company. One event per
 * withdraw authority when its newly deactivating stake reaches the threshold.
 */
export function detectDeactivations(company: Company, prev: CompanySnapshot | null, cur: CompanySnapshot): StEvent[] {
  const events: StEvent[] = [];
  const links = new Map(company.withdrawAuthorities.map((w) => [w.address, w]));
  for (const v of cur.validators) {
    const before = new Map<string, StakeAccountView>();
    for (const a of prev?.validators.find((x) => x.vote === v.vote)?.stakeAccounts ?? []) before.set(a.address, a);
    const fresh = new Map<string, StakeAccountView[]>();
    for (const a of v.stakeAccounts) {
      if (a.status !== "deactivating" || !links.has(a.withdrawer)) continue;
      const was = before.get(a.address);
      if (was && (was.status === "deactivating" || was.status === "inactive")) continue;
      const list = fresh.get(a.withdrawer) ?? [];
      list.push(a);
      fresh.set(a.withdrawer, list);
    }
    for (const [withdrawer, accounts] of fresh) {
      const sol = accounts.reduce((s, a) => s + a.sol, 0);
      if (sol < THRESHOLDS.deactivationSol) continue;
      const w = links.get(withdrawer)!;
      const confidence = weakest([w.confidence, v.confidence]);
      const b = base(company, "stake_deactivation", cur.at, confidence, [w.source]);
      events.push({
        id: eventId("stake_deactivation", company.id, v.vote, withdrawer, cur.epoch, accounts.map((a) => a.address).sort().join(",")),
        ...b,
        epoch: cur.epoch,
        sentence:
          `${fmtSol(sol)} of stake deactivating on ${possessive(company.shortName)} validator ${v.name} (${shortAddr(v.vote)}) ` +
          `from withdraw authority ${shortAddr(withdrawer)}, ${w.label} (${CONFIDENCE_LABEL[w.confidence]}). ` +
          `Deactivated SOL becomes withdrawable at the next epoch boundary.${filingClause(b.nextFiling)}`,
        amounts: { sol, accounts: accounts.length },
        accounts: [
          { address: v.vote, role: "company validator (vote account)", url: accountUrl(v.vote), confidence: v.confidence },
          { address: withdrawer, role: "withdraw authority", url: accountUrl(withdrawer), confidence: w.confidence },
          ...accounts.map((a) => ({ address: a.address, role: "stake account", url: accountUrl(a.address), confidence: w.confidence })),
        ],
      });
    }
  }
  return events;
}

/** Stake accounts of at least the threshold that appeared on a company validator since the previous snapshot. */
export function detectNewStakeAccounts(company: Company, prev: CompanySnapshot | null, cur: CompanySnapshot): StEvent[] {
  if (!prev) return [];
  const events: StEvent[] = [];
  const links = new Map(company.withdrawAuthorities.map((w) => [w.address, w]));
  for (const v of cur.validators) {
    const pv = prev.validators.find((x) => x.vote === v.vote);
    if (!pv) continue;
    const seen = new Set(pv.stakeAccounts.map((a) => a.address));
    for (const a of v.stakeAccounts) {
      if (seen.has(a.address) || a.sol < THRESHOLDS.newStakeAccountSol || a.status === "inactive") continue;
      const w = links.get(a.withdrawer);
      const confidence: Confidence = w ? weakest([w.confidence, v.confidence]) : "inferred";
      const owner = w
        ? `withdraw authority ${shortAddr(a.withdrawer)}, ${w.label} (${CONFIDENCE_LABEL[w.confidence]})`
        : `withdraw authority ${shortAddr(a.withdrawer)}, not attributed to ${company.shortName}`;
      const b = base(company, "new_stake_account", cur.at, confidence, w ? [w.source] : []);
      events.push({
        id: eventId("new_stake_account", company.id, a.address),
        ...b,
        epoch: cur.epoch,
        sentence:
          `New stake account ${shortAddr(a.address)} with ${fmtSol(a.sol)} delegated to ${possessive(company.shortName)} validator ${v.name} ` +
          `(${a.status}), ${owner}.${filingClause(b.nextFiling)}`,
        amounts: { sol: a.sol },
        accounts: [
          { address: a.address, role: "stake account", url: accountUrl(a.address), confidence: w?.confidence ?? null },
          { address: a.withdrawer, role: "withdraw authority", url: accountUrl(a.withdrawer), confidence: w?.confidence ?? null },
          { address: v.vote, role: "company validator (vote account)", url: accountUrl(v.vote), confidence: v.confidence },
        ],
      });
    }
  }
  return events;
}

export interface SupplyPoint {
  at: string;
  supply: number;
  /** Transaction that produced the point, when known (backfilled series). */
  signature?: string;
}

/**
 * Scans a supply series for moves of at least the threshold within 24 h.
 * The reference is the supply 24 h earlier, or the supply at the previous
 * alert if that is more recent, so one move is reported once and a second
 * large move inside the same day is still reported on its own.
 */
export function detectLstSupplyChanges(company: Company, mint: string, series: SupplyPoint[]): StEvent[] {
  const lst = company.lsts.find((l) => l.mint === mint);
  if (!lst || series.length < 2) return [];
  const pts = [...series].sort((a, b) => a.at.localeCompare(b.at));
  const events: StEvent[] = [];
  let last: { t: number; supply: number; at: string } | null = null;
  let j = 0;
  for (let i = 1; i < pts.length; i++) {
    const cur = pts[i]!;
    const t = Date.parse(cur.at);
    // Latest point at or before t - 24 h (its supply is the supply 24 h ago), else the earliest point.
    while (j + 1 < i && Date.parse(pts[j + 1]!.at) <= t - THRESHOLDS.lstWindowMs) j++;
    const windowRef = pts[j]!;
    const fromLast = last !== null && t - last.t < THRESHOLDS.lstWindowMs;
    const refSupply = fromLast ? last!.supply : windowRef.supply;
    const refT = fromLast ? last!.t : Math.max(Date.parse(windowRef.at), t - THRESHOLDS.lstWindowMs);
    const change = refSupply > 0 ? (cur.supply - refSupply) / refSupply : 0;
    if (Math.abs(change) < THRESHOLDS.lstSupplyChange) continue;
    last = { t, supply: cur.supply, at: cur.at };
    const up = change > 0;
    const span = t - refT;
    const windowLabel = span < 3_600_000 ? `${Math.max(1, Math.round(span / 60_000))} min` : `${Math.round(span / 3_600_000)} h`;
    const b = base(company, "lst_supply_change", cur.at, lst.confidence, [lst.source]);
    events.push({
      id: eventId("lst_supply_change", mint, cur.at, up ? "up" : "down"),
      ...b,
      epoch: null,
      sentence:
        `${lst.symbol} supply ${up ? "rose" : "fell"} ${fmtPct(Math.abs(change))} in ${windowLabel} ` +
        `(${Math.round(refSupply).toLocaleString("en-US")} → ${Math.round(cur.supply).toLocaleString("en-US")}): ` +
        `SOL ${up ? "entered" : "left"} ${possessive(company.shortName)} ${lst.confidence === "branded" ? "company-branded stake pool" : `stake pool (${CONFIDENCE_LABEL[lst.confidence]})`} ${lst.symbol}` +
        `${lst.treasuryShare === "unknown_share" ? " (pool open to outside holders)" : ""}.${filingClause(b.nextFiling)}`,
      amounts: { from: refSupply, to: cur.supply, change: cur.supply - refSupply, pct: change },
      accounts: [
        { address: mint, role: `${lst.symbol} mint`, url: accountUrl(mint), confidence: lst.confidence },
        ...(lst.pool ? [{ address: lst.pool, role: `${lst.symbol} stake pool`, url: accountUrl(lst.pool), confidence: lst.confidence }] : []),
        ...(cur.signature ? [{ address: cur.signature, role: "transaction", url: txUrl(cur.signature), confidence: null }] : []),
      ],
    });
  }
  return events;
}

/** Kamino obligations whose LTV reached 95% of their liquidation LTV since the previous snapshot. */
export function detectKaminoNearLiquidation(company: Company, prev: CompanySnapshot | null, cur: CompanySnapshot): StEvent[] {
  const events: StEvent[] = [];
  for (const k of cur.kamino) {
    if (k.healthRatio < THRESHOLDS.kaminoHealth) continue;
    const before: KaminoSnapshot | undefined = prev?.kamino.find((x) => x.address === k.address);
    if (before && before.healthRatio >= THRESHOLDS.kaminoHealth) continue;
    const ref = company.kamino.find((x) => x.address === k.address);
    const link = ref ? `${CONFIDENCE_LABEL[ref.confidence]} link to ${company.shortName}` : `linked to ${company.shortName}`;
    const reached = k.healthRatio >= 1;
    const b = base(company, "kamino_near_liquidation", cur.at, k.confidence, ref ? [ref.source] : []);
    events.push({
      id: eventId("kamino_near_liquidation", k.address, cur.at.slice(0, 13)),
      ...b,
      epoch: cur.epoch,
      sentence:
        `Kamino obligation ${shortAddr(k.address)} (${link}) ${reached ? "has reached" : "is within 5% of"} its liquidation LTV: ` +
        `${fmtPct(k.ltv)} against ${fmtPct(k.liquidationLtv)}, ${fmtSol(k.collateralSol)} collateral against ${fmtUsd(k.debtValueUsd)} debt` +
        `${k.liquidationPriceUsd !== null ? `; liquidation at SOL ${fmtUsd(k.liquidationPriceUsd)} (now ${fmtUsd(k.solPriceUsd)})` : ""}.${filingClause(b.nextFiling)}`,
      amounts: { ltv: k.ltv, liquidationLtv: k.liquidationLtv, collateralSol: k.collateralSol, debtUsd: k.debtValueUsd, liquidationPriceUsd: k.liquidationPriceUsd, solPriceUsd: k.solPriceUsd },
      accounts: [
        { address: k.address, role: "Kamino obligation", url: accountUrl(k.address), confidence: k.confidence },
        { address: k.owner, role: "obligation owner", url: accountUrl(k.owner), confidence: k.confidence },
      ],
    });
  }
  return events;
}

/** All snapshot-to-snapshot detectors. LST supply moves are detected over series (see detectLstSupplyChanges). */
export function detectSnapshotEvents(company: Company, prev: CompanySnapshot | null, cur: CompanySnapshot): StEvent[] {
  return [...detectDeactivations(company, prev, cur), ...detectNewStakeAccounts(company, prev, cur), ...detectKaminoNearLiquidation(company, prev, cur)];
}

/** Words that would claim intent or a completed sale; event text describes account movements only. */
export const FORBIDDEN_WORDS = /\b(sold|sells?|selling|dump(ed|ing)?|liquidated)\b/i;
