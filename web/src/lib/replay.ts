// Turns one company's API payload into the moments the out-and-back object replays.
// Every moment is a real reading from the API: a supply move with its transaction, an account
// that appeared on the company's validator, or a dated company statement. Nothing is interpolated
// except the readout ticker while grains cross the gate.

import { compact, day, fmt, formShort, short, solscanAccount, trimSentence, utc } from "./format";
import type { CompanyDetail, Confidence, StEvent } from "./types";

const DAY = 86_400_000;
/** A replay covers the moves within this span before the latest one. */
const EPISODE_MS = 14 * DAY;
const MAX_MOVES = 6;

export type MomentKind = "start" | "move" | "account" | "statement" | "now";

export interface ReplayMoment {
  id: string;
  kind: MomentKind;
  /** ISO timestamp used for ordering. */
  at: string;
  /** Readout "when" text. */
  when: string;
  /** Short scrubber label. */
  chip: string;
  chipDate: string;
  /** Token supply shown once the moment has played. */
  supply: number;
  from?: number;
  to?: number;
  sentence: string;
  link?: { href: string; label: string };
  filing: string;
  confidence?: Confidence;
  /** A dotted outline the object draws for an inferred account (upper bound only). */
  mark?: { sol: number; address: string; withdrawer: string; title: string; note: string };
  statement?: string;
  unverified?: boolean;
}

export interface ReplayModel {
  companyId: string;
  companyName: string;
  companyShort: string;
  symbol: string;
  unit: number;
  rate: number;
  lstConfidence: Confidence;
  openPool: boolean;
  gate: { address: string; confidenceLabel: string };
  moments: ReplayMoment[];
  now: { supply: number; sol: number; at: string; stakeLine: string };
  ring: { address: string; sol: number; epoch: number | null; status: string; afterMomentId: string | null } | null;
  filing: { form: string; deadline: string; daysUntil: number } | null;
  liveSentence: string;
  story: { chain: string; sentences: string[]; filingLine: string | null };
  historyNote: string | null;
}

const daysUntil = (deadline: string, atIso: string) => {
  const d = new Date(atIso);
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((Date.parse(deadline) - today) / DAY);
};

/** The company name used in sentences: the API's own sentences start with it ("Forward last reported …"). */
function shortName(d: CompanyDetail): string {
  const s = d.reconciliation.sentences[0];
  const m = s ? /^(.*?) last reported /.exec(s) : null;
  return m ? m[1] : d.company.name;
}

const possessive = (n: string) => (n.endsWith("s") ? `${n}'` : `${n}'s`);

/** "Dec 4–5" or "Nov 30–Dec 1" or "Dec 8". */
function dayRange(a: string, b: string): string {
  const da = day(a), db = day(b);
  if (da === db) return da;
  const [ma] = da.split(" "), [mb, dbn] = db.split(" ");
  return ma === mb ? `${da}–${dbn}` : `${da}–${db}`;
}

/** The pool's moves that the object can replay, or null when the company has none. */
export function lstEvents(d: CompanyDetail, symbol: string): StEvent[] {
  return d.events
    .filter((e) => e.kind === "lst_supply_change" && e.accounts.some((a) => a.role === `${symbol} mint`))
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** Picks the company's LST with the most recent move. */
export function replayableLst(d: CompanyDetail): string | null {
  let best: { symbol: string; at: string } | null = null;
  for (const l of d.timeline.lst) {
    const ev = lstEvents(d, l.symbol);
    const last = ev[ev.length - 1];
    if (last && d.onchain?.lsts.some((x) => x.symbol === l.symbol && x.pool) && (!best || last.at > best.at)) best = { symbol: l.symbol, at: last.at };
  }
  return best?.symbol ?? null;
}

export function buildReplay(d: CompanyDetail, symbol: string): ReplayModel | null {
  const lstSrc = d.sources.lsts.find((l) => l.symbol === symbol);
  const live = d.onchain?.lsts.find((l) => l.symbol === symbol);
  const tl = d.timeline.lst.find((l) => l.symbol === symbol);
  if (!lstSrc || !live?.pool || !tl || !lstSrc.withdrawAuthority) return null;
  const all = lstEvents(d, symbol);
  if (all.length === 0) return null;

  const name = shortName(d);
  const rate = live.pool.rate;
  const nf = d.nextFiling;
  const latest = all[all.length - 1];
  const moves = all.filter((e) => Date.parse(e.at) >= Date.parse(latest.at) - EPISODE_MS).slice(-MAX_MOVES);
  const first = moves[0];
  const windowStart = Date.parse(first.at) - 2 * DAY;
  const verifiedFrom = (() => {
    const m = tl.historyNote ? /From (\w{3} \d{1,2} \d{4}) on/.exec(tl.historyNote) : null;
    return m ? Date.parse(m[1] + " UTC") : null;
  })();
  const filingAt = (atIso: string) => (nf ? `${formShort(nf.form)} due in ${daysUntil(nf.deadline, atIso)} days` : "no filing calendar");
  const gateAddr = lstSrc.withdrawAuthority;
  const gateSrc = d.sources.withdrawAuthorities.find((w) => w.address === gateAddr);
  const poolKind = lstSrc.confidence === "branded" ? "company-branded stake pool" : "stake pool";

  const moments: ReplayMoment[] = [];

  // Start: the supply before the first move, timed by the transaction that set it when there is one.
  const startSupply = first.amounts.from ?? 0;
  const setter = [...tl.bigMoves].reverse().find((m) => m.at < first.at && Math.abs(m.supply - startSupply) < 1);
  const startAt = setter?.at ?? new Date(Date.parse(first.at) - 1000).toISOString();
  moments.push({
    id: "start",
    kind: "start",
    at: startAt,
    when: setter ? utc(setter.at) : `Before ${utc(first.at)}`,
    chip: compact(startSupply),
    chipDate: day(startAt),
    supply: startSupply,
    sentence: `${symbol}, ${possessive(name)} ${poolKind}, before the moves below.` + (d.reconciliation.reported.latest ? ` ${name} last reported ${fmt(d.reconciliation.reported.latest.sol)} SOL as of ${day(d.reconciliation.reported.latest.asOf ?? "")}.` : ""),
    link: setter ? { href: setter.url, label: "Solscan" } : undefined,
    filing: filingAt(startAt),
    confidence: lstSrc.confidence,
  });

  for (const e of moves) {
    const from = e.amounts.from ?? 0, to = e.amounts.to ?? 0;
    const tx = e.accounts.find((a) => a.role === "transaction");
    moments.push({
      id: e.id,
      kind: "move",
      at: e.at,
      when: utc(e.at),
      chip: (to < from ? "−" : "+") + compact(Math.abs(to - from)),
      chipDate: day(e.at),
      supply: to,
      from,
      to,
      sentence: trimSentence(e.sentence),
      link: tx ? { href: tx.url, label: "Solscan" } : undefined,
      filing: e.nextFiling ? `${formShort(e.nextFiling.form)} due in ${e.nextFiling.daysUntil} days` : filingAt(e.at),
      confidence: e.confidence,
      unverified: verifiedFrom !== null && Date.parse(e.at) < verifiedFrom,
    });
  }

  const lastMoveAt = Date.parse(moves[moves.length - 1].at);
  const nowAt = d.onchain?.at ?? new Date().toISOString();
  const inWindow = (ms: number) => ms >= windowStart && ms <= Date.parse(nowAt);

  // Accounts that appeared on the company's validators, at inferred confidence: drawn as dotted outlines.
  for (const v of d.onchain?.validators ?? []) {
    for (const g of v.linked) {
      if (g.confidence !== "inferred" || g.withdrawer === gateAddr) continue;
      const src = d.sources.withdrawAuthorities.find((w) => w.address === g.withdrawer);
      const asOf = src?.source.asOf;
      if (!asOf || !inWindow(Date.parse(asOf))) continue;
      const acct = v.stakeAccounts.filter((s) => s.withdrawer === g.withdrawer).sort((a, b) => b.sol - a.sol)[0];
      const at = asOf + "T12:00:00.000Z";
      moments.push({
        id: `acct-${g.withdrawer}`,
        kind: "account",
        at,
        when: `${day(asOf)}, ${v.name} validator`,
        chip: `${compact(g.total)} SOL`,
        chipDate: day(asOf),
        supply: 0,
        sentence:
          `A separate ${fmt(g.total)} SOL of stake appears on ${possessive(name)} validator` +
          (acct ? ` in account ${short(acct.address)}` : "") +
          `, withdrawer ${short(g.withdrawer)}. Inferred: the company has not published it, so it counts toward the upper bound only.`,
        link: { href: solscanAccount(acct?.address ?? g.withdrawer), label: "Solscan" },
        filing: filingAt(at),
        confidence: "inferred",
        mark: {
          sol: g.total,
          address: acct?.address ?? g.withdrawer,
          withdrawer: g.withdrawer,
          title: `${short(acct?.address ?? g.withdrawer)} · ${fmt(g.total)} SOL`,
          note: `separate stake, appeared ${day(asOf)}`,
        },
      });
    }
  }

  // Stake events on the company's validators in the same span (readout only: no mark, no attribution).
  for (const e of d.events) {
    if (e.kind === "lst_supply_change" || !inWindow(Date.parse(e.at))) continue;
    const acct = e.accounts.find((a) => a.role === "stake account") ?? e.accounts[0];
    moments.push({
      id: e.id,
      kind: "account",
      at: e.at,
      when: utc(e.at),
      chip: e.amounts.sol != null ? `${compact(e.amounts.sol)} SOL` : e.kind.replace(/_/g, " "),
      chipDate: day(e.at),
      supply: 0,
      sentence: trimSentence(e.sentence),
      link: acct ? { href: acct.url, label: "Solscan" } : undefined,
      filing: e.nextFiling ? `${formShort(e.nextFiling.form)} due in ${e.nextFiling.daysUntil} days` : filingAt(e.at),
      confidence: e.confidence,
    });
  }

  // Dated company statements.
  for (const n of d.company.notes) {
    const m = /^(\w{3} \d{1,2} \d{4}): (.*)$/.exec(n);
    if (!m) continue;
    const ms = Date.parse(m[1] + " UTC");
    if (!Number.isFinite(ms) || !inWindow(ms + DAY - 1)) continue;
    const at = new Date(ms + 12 * 3_600_000 + 1000).toISOString();
    moments.push({
      id: `note-${ms}`,
      kind: "statement",
      at,
      when: `${day(at)}, company statement`,
      chip: "statement",
      chipDate: day(at),
      supply: 0,
      sentence: m[2],
      filing: filingAt(at),
      statement: m[2],
    });
  }

  const order: Record<MomentKind, number> = { start: 0, move: 1, account: 2, statement: 3, now: 4 };
  moments.sort((a, b) => a.at.localeCompare(b.at) || order[a.kind] - order[b.kind]);
  // Carry the supply forward into moments that are not supply moves.
  let s = startSupply;
  for (const m of moments) {
    if (m.kind === "move") s = m.to ?? s;
    else if (m.kind !== "start") m.supply = s;
  }

  // Stake under the pool's own withdraw authority, from the latest chain read.
  const gateGroup = d.onchain?.validators.flatMap((v) => v.linked).find((g) => g.withdrawer === gateAddr);
  const parts: string[] = [];
  const gateAccts = (d.onchain?.validators ?? []).flatMap((v) => v.stakeAccounts).filter((a) => a.withdrawer === gateAddr);
  const activating = gateAccts.filter((a) => a.status === "activating").sort((a, b) => b.sol - a.sol)[0];
  if (gateGroup) {
    if (gateGroup.activating >= 1) parts.push(`${fmt(gateGroup.activating)} SOL activating${activating?.activationEpoch != null ? ` in epoch ${activating.activationEpoch}` : ""}`);
    if (gateGroup.active >= 1) parts.push(`${fmt(gateGroup.active)} SOL active`);
    if (gateGroup.deactivating >= 1) parts.push(`${fmt(gateGroup.deactivating)} SOL deactivating`);
  }
  const stakeLine = parts.length ? `${parts.join(" and ")}, under withdraw authority ${short(gateAddr)}.` : `No stake account under withdraw authority ${short(gateAddr)} in the latest read.`;

  // The activating stake account, tied to the inflow whose size it matches at today's pool rate.
  let ring: ReplayModel["ring"] = null;
  if (activating && activating.sol > 1000) {
    const match = moments.find((m) => m.kind === "move" && (m.to ?? 0) > (m.from ?? 0) && Math.abs(((m.to! - m.from!) * rate) / activating.sol - 1) < 0.01);
    ring = { address: activating.address, sol: activating.sol, epoch: activating.activationEpoch, status: activating.status, afterMomentId: match?.id ?? null };
  }

  const nowSupply = live.supply;
  moments.push({
    id: "now",
    kind: "now",
    at: nowAt,
    when: `Now, chain read ${utc(nowAt)}`,
    chip: compact(nowSupply),
    chipDate: "Now",
    supply: nowSupply,
    sentence: stakeLine,
    link: { href: solscanAccount(live.pool.address), label: "pool on Solscan" },
    filing: nf ? `${formShort(nf.form)} due in ${nf.daysUntil} days` : "no filing calendar",
    confidence: lstSrc.confidence,
  });

  // Headline sentences, built from the moves in order.
  const groups: Array<{ dir: number; from: number; to: number; amount: number; a: string; b: string; ids: string[] }> = [];
  for (const m of moments.filter((x) => x.kind === "move")) {
    const dir = Math.sign(m.to! - m.from!);
    const g = groups[groups.length - 1];
    if (g && g.dir === dir && Date.parse(m.at) - Date.parse(g.b) < 2 * DAY) {
      g.to = m.to!;
      g.amount += Math.abs(m.to! - m.from!);
      g.b = m.at;
      g.ids.push(m.id);
    } else groups.push({ dir, from: m.from!, to: m.to!, amount: Math.abs(m.to! - m.from!), a: m.at, b: m.at, ids: [m.id] });
  }
  const sentences: string[] = [];
  let sawOut = false;
  for (const g of groups) {
    const when = `On ${dayRange(g.a, g.b)}`;
    if (g.dir < 0) {
      sentences.push(sawOut ? `${when}, ${compact(g.amount)} ${symbol} left again.` : `${when}, ${symbol} supply fell from ${compact(g.from)} to ${compact(g.to)}.`);
      sawOut = true;
    } else {
      const stake = ring && g.ids.includes(ring.afterMomentId ?? "") ? `: ${compact(ring.sol)} SOL of stake under the pool's own withdraw authority` : "";
      sentences.push(sawOut ? `${when}, ${compact(g.amount)} ${symbol} came back${stake}.` : `${when}, ${symbol} supply rose from ${compact(g.from)} to ${compact(g.to)}${stake}.`);
    }
  }
  const chainVals = [startSupply, ...groups.map((g) => g.to)];
  const chain = `${symbol} supply: ${chainVals.map(compact).join(" → ")}`;
  const filingLine = nf ? `${possessive(name)} ${formShort(nf.form)} is due ${day(nf.deadline)}.` : null;

  const liveSentence =
    `${symbol}, ${possessive(name)} ${poolKind}: ` +
    moments
      .filter((m) => m.kind === "move" || m.kind === "start")
      .map((m) => (m.kind === "start" ? `${fmt(m.supply)} on ${m.chipDate}` : `${m.to! < m.from! ? "fell" : "rose"} to ${fmt(m.to!)} on ${m.chipDate}`))
      .join(", ") +
    `; now ${fmt(nowSupply)} ${symbol}, which is ${fmt(live.pool.totalSol)} SOL. ${stakeLine}` +
    (nf ? ` ${formShort(nf.form)} due in ${nf.daysUntil} days.` : "");

  return {
    companyId: d.company.id,
    companyName: d.company.name,
    companyShort: name,
    symbol,
    unit: 1000,
    rate,
    lstConfidence: lstSrc.confidence,
    openPool: lstSrc.treasuryShare === "unknown_share",
    gate: { address: gateAddr, confidenceLabel: gateSrc?.confidence === "branded" ? "company-branded" : gateSrc?.confidence ?? "company-branded" },
    moments,
    now: { supply: nowSupply, sol: live.pool.totalSol, at: nowAt, stakeLine },
    ring,
    filing: nf ? { form: formShort(nf.form), deadline: nf.deadline, daysUntil: nf.daysUntil } : null,
    liveSentence,
    story: { chain, sentences, filingLine },
    historyNote: tl.historyNote,
  };
}

export const lastMoveAt = (m: ReplayModel) => [...m.moments].reverse().find((x) => x.kind === "move")?.at ?? null;
