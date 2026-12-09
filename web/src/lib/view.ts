// Plain-language readings of one company's reconciliation, built only from API fields.

import { fmt, short } from "./format";
import type { CompanyDetail, CompanyRow, Confidence, ObservedItem, StEvent } from "./types";

export interface CompanyView {
  row: CompanyRow;
  detail: CompanyDetail | null;
  verified: number | null;
  upper: number | null;
  /** Strongest confidence among accounts that count as verified. */
  fillConf: Confidence;
  /** Why verifiable is zero, in the API's own words where it has them. */
  zeroWhy: string | null;
  /** What the upper bound adds beyond verified. */
  upperWhy: string | null;
  levels: Array<{ level: Confidence; sol: number }>;
  reportedUrl: string | null;
}

const counts = (i: ObservedItem) => i.countsTowardTreasury && (i.confidence === "published" || i.confidence === "branded");

export function companyView(row: CompanyRow, detail: CompanyDetail | null): CompanyView {
  const rec = detail?.reconciliation;
  const items = rec?.observed.items ?? [];
  const watched = row.coverage === "watched";
  const verified = watched && rec?.observed.at ? rec.observed.verifiableSol : null;
  const upper = watched && rec?.observed.at ? rec.observed.upperBoundSol : null;
  const fillConf: Confidence = items.some((i) => counts(i) && i.confidence === "published") ? "published" : "branded";

  let zeroWhy: string | null = null;
  if (watched && verified === 0 && detail) {
    const openPool = detail.sources.lsts.find((l) => l.treasuryShare === "unknown_share");
    const unpublished = detail.company.notes.find((n) => /not published|not self-custody|third-party stake/i.test(n));
    if (openPool) zeroWhy = `its branded ${openPool.symbol} pool is open to outside holders, and the company's share is not published`;
    else if (unpublished) zeroWhy = unpublished.replace(/\.$/, "").replace(/^Treasury sits/, "treasury sits");
    else zeroWhy = rec?.sentences[1]?.replace(/\.$/, "") ?? "no company-published account holds treasury only";
  }

  let upperWhy: string | null = null;
  if (watched && upper != null && detail) {
    const parts: string[] = [];
    for (const i of items) {
      if (counts(i)) continue;
      if (i.kind === "lst_pool") parts.push(`${i.label.split(" stake pool")[0]} pool at full size`);
      else if (i.kind === "kamino_collateral") parts.push(`${fmt(i.sol)} SOL in a Kamino obligation (${i.confidence === "inferred" ? "inferred" : i.confidenceLabel})`);
      else parts.push(`${fmt(i.sol)} SOL under an ${i.confidence === "inferred" ? "inferred" : i.confidenceLabel} withdraw authority`);
    }
    if (parts.length === 0) upperWhy = upper === 0 ? "nothing published to check" : "same as verified";
    else upperWhy = "adds " + parts.join("; ");
    if (row.reportedSol && upper > row.reportedSol) upperWhy += "; more than reported";
  }

  const byLevel = new Map<Confidence, number>();
  for (const i of items) byLevel.set(i.confidence, (byLevel.get(i.confidence) ?? 0) + i.sol);
  const order: Confidence[] = ["published", "branded", "third_party", "inferred"];
  const levels = order.filter((l) => (byLevel.get(l) ?? 0) > 0).map((l) => ({ level: l, sol: byLevel.get(l)! }));

  return {
    row,
    detail,
    verified,
    upper,
    fillConf,
    zeroWhy,
    upperWhy,
    levels,
    reportedUrl: rec?.reported.latest?.sourceUrl ?? null,
  };
}

/** Which way an event moved, for the lane glyph. */
export function eventDir(e: StEvent): 1 | -1 | 0 {
  if (e.kind === "lst_supply_change") return (e.amounts.change ?? 0) < 0 ? 1 : -1;
  if (e.kind === "stake_deactivation") return 1;
  return 0;
}

/** The Solscan links an event carries: the transaction first, then the accounts. */
export function eventLinks(e: StEvent) {
  const tx = e.accounts.find((a) => a.role === "transaction");
  const others = e.accounts.filter((a) => a.role !== "transaction" && !/mint|vote account/.test(a.role)).slice(0, 2);
  return [
    ...(tx ? [{ href: tx.url, label: "Transaction on Solscan" }] : []),
    ...others.map((a) => ({ href: a.url, label: `${a.role[0].toUpperCase()}${a.role.slice(1)} ${short(a.address)}` })),
  ];
}
