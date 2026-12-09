import { bigMoves, dailyCloses, reconstructSeries, type SupplyPointFull } from "./backfill.ts";
import type { Receipt } from "./cg/client.ts";
import { dataQualityNotes, type CgChartPoint, type CgEntity, type CgTx, type OnchainTokenPrice } from "./cg/parse.ts";
import { COMPANIES, CONFIDENCE_LABEL, companyById, type Company } from "./companies.ts";
import type { Db } from "./db/db.ts";
import type { StEvent } from "./events.ts";
import { nextFilingDeadline } from "./filings.ts";
import { DEFAULT_GRID, ladder, ladderRow, legFromKamino, legsByPrice, legsFromLoan, undisclosedLoans, type LadderLeg } from "./ladder.ts";
import { cgReported, corrections, reconcile, type Correction, type Reconciliation } from "./reconcile.ts";
import { BACKFILL_SINCE } from "./recorder.ts";
import type { CompanySnapshot } from "./snapshot.ts";
import { isoDay } from "./util.ts";

interface Parsed<T> {
  value: T;
  receipt: Receipt;
}

export function createService(db: Db, companies: readonly Company[] = COMPANIES, now: () => number = Date.now) {
  function cgParsed<T>(endpoint: string, entityId: string | null): Parsed<T> | null {
    const r = db.latestCg(endpoint, entityId);
    if (!r || r.parsed === null) return null;
    return {
      value: JSON.parse(r.parsed) as T,
      receipt: { id: r.receipt_id, endpoint: r.endpoint, url: r.url, fetchedAt: r.fetched_at, bodySha256: r.body_sha256 },
    };
  }

  function cgFor(c: Company) {
    const entity = cgParsed<CgEntity>("/public_treasury/{entity_id}", c.cgEntityId);
    const txs = cgParsed<CgTx[]>("/public_treasury/{entity_id}/transaction_history", c.cgEntityId);
    const chart = cgParsed<CgChartPoint[]>("/public_treasury/{entity_id}/{coin_id}/holding_chart", c.cgEntityId);
    return { entity, txs, chart };
  }

  function solPrice(): { usd: number; at: string; receipt: Receipt } | null {
    const p = cgParsed<{ usd: number; updatedAt: string | null }>("/simple/price", null);
    return p ? { usd: p.value.usd, at: p.value.updatedAt ?? p.receipt.fetchedAt, receipt: p.receipt } : null;
  }

  function supplyPoints(mint: string, decimals: number): SupplyPointFull[] {
    const anchor = db.supplyAnchor(mint);
    return anchor ? reconstructSeries(db.supplyChanges(mint), anchor, decimals) : [];
  }

  /** Verifiable SOL at the disclosure date: whole-treasury LST supply then, at today's pool rate. */
  function observedAtDisclosure(c: Company, snap: CompanySnapshot | null): { sol: number; basis: string } | null {
    const f = c.latestDisclosure;
    if (!f || !snap) return null;
    let sol = 0;
    const parts: string[] = [];
    for (const l of c.lsts.filter((x) => x.treasuryShare === "whole")) {
      const pts = supplyPoints(l.mint, l.decimals);
      const live = snap.lsts.find((x) => x.mint === l.mint);
      if (pts.length === 0 || !live?.pool) return null;
      const closes = dailyCloses(pts, f.asOf, f.asOf);
      const then = closes[0]?.supply;
      if (then === undefined) return null;
      sol += then * live.pool.rate;
      parts.push(
        `${l.symbol} supply at end of ${f.asOf} from mint/burn history (${Math.round(then).toLocaleString("en-US")}), valued at today's pool rate` +
          (l.historyNote ? "; this part of the history is not fully verified (see the LST history note)" : ""),
      );
    }
    return parts.length ? { sol, basis: parts.join("; ") } : null;
  }

  function reconciliation(c: Company): { rec: Reconciliation; corrections: Correction[]; snapshot: CompanySnapshot | null } {
    const { entity, txs } = cgFor(c);
    const cg = cgReported(entity?.value ?? null, txs?.value ?? [], entity?.receipt ?? null);
    const snapshot = db.latestSnapshot(c.id);
    const rec = reconcile({ company: c, cg, snapshot, observedAtDisclosure: observedAtDisclosure(c, snapshot) });
    return { rec, corrections: corrections(c, cg, rec), snapshot };
  }

  function nextFiling(c: Company) {
    return c.filingCalendar ? nextFilingDeadline(c.filingCalendar, now()) : null;
  }

  function companies_() {
    return companies.map((c) => {
      const { rec } = reconciliation(c);
      const last = db.events({ companyId: c.id, limit: 1 })[0] ?? null;
      return {
        id: c.id,
        name: c.name,
        ticker: c.ticker,
        coverage: c.coverage,
        reportedSol: rec.reported.latest?.sol ?? null,
        reportedAsOf: rec.reported.latest?.asOf ?? null,
        reportedFrom: rec.reported.latest?.from ?? null,
        coingeckoSol: rec.reported.coingecko?.sol ?? null,
        verifiableSol: rec.observed.at ? rec.observed.verifiableSol : null,
        verifiablePct: rec.verifiablePct,
        upperBoundPct: rec.upperBoundPct,
        observedAt: rec.observed.at,
        nextFiling: nextFiling(c),
        lastEvent: last ? { at: last.at, kind: last.kind, sentence: last.sentence } : null,
      };
    });
  }

  function ladderLegs(): LadderLeg[] {
    const legs: LadderLeg[] = [];
    for (const c of companies) {
      for (const l of c.loans) legs.push(...legsFromLoan(c.id, l));
      const snap = db.latestSnapshot(c.id);
      for (const k of snap?.kamino ?? []) {
        const ref = c.kamino.find((x) => x.address === k.address);
        if (!ref) continue;
        const leg = legFromKamino(c.id, k, ref.confidence, ref.source);
        if (leg) legs.push(leg);
      }
    }
    return legsByPrice(legs);
  }

  function ladder_(price?: number) {
    const legs = ladderLegs();
    const sol = solPrice();
    return {
      solPrice: sol ? { usd: sol.usd, at: sol.at, receipt: sol.receipt } : null,
      method:
        "For each collateral pool, the whole collateral counts once: as hard (a lender may sell) when the price is at or below a liquidation or LTV-cap trigger, " +
        "else as soft (margin call, the company can still cure) when at or below a margin-call trigger. Filing triggers are computed from disclosed loan, collateral and ratios; Kamino prices are live.",
      at: price !== undefined ? { ...ladderRow(legs, price), triggered: legs.filter((l) => price <= l.triggerPriceUsd) } : null,
      grid: ladder(legs, DEFAULT_GRID),
      legs,
      undisclosed: undisclosedLoans(companies),
    };
  }

  function lstTimeline(c: Company) {
    return c.lsts.map((l) => {
      const pts = supplyPoints(l.mint, l.decimals);
      const anchor = db.supplyAnchor(l.mint);
      const from = isoDay(anchor?.sinceMs ?? BACKFILL_SINCE);
      return {
        symbol: l.symbol,
        mint: l.mint,
        confidence: l.confidence,
        treasuryShare: l.treasuryShare,
        historyNote: l.historyNote ?? null,
        source: "mint and burn instructions (via the pool's manager fee account), anchored on getTokenSupply",
        anchor: anchor ? { supply: Number(anchor.supplyRaw) / 10 ** l.decimals, slot: anchor.slot, updatedAt: anchor.updatedAt } : null,
        changes: pts.length,
        daily: pts.length ? dailyCloses(pts, from, isoDay(now())) : [],
        bigMoves: bigMoves(pts).map((p) => ({ ...p, url: `https://solscan.io/tx/${p.signature}` })),
      };
    });
  }

  function company(id: string) {
    const c = companyById(id) ?? companies.find((x) => x.cgEntityId === id || x.ticker.toLowerCase() === id.toLowerCase());
    if (!c) return null;
    const { rec, corrections: corr, snapshot } = reconciliation(c);
    const { entity, txs, chart } = cgFor(c);
    const since = new Date(now() - 30 * 86_400_000).toISOString();
    const validatorSeries = c.validators.map((v) => ({
      vote: v.vote,
      name: v.name,
      active: db.metricSeries(c.id, "validator_active_sol", v.vote, since),
      activating: db.metricSeries(c.id, "validator_activating_sol", v.vote, since),
      deactivating: db.metricSeries(c.id, "validator_deactivating_sol", v.vote, since),
    }));
    const kaminoSeries = c.kamino.map((k) => ({
      address: k.address,
      ltv: db.metricSeries(c.id, "kamino_ltv", k.address, since),
      liquidationPriceUsd: db.metricSeries(c.id, "kamino_liquidation_price_usd", k.address, since),
    }));
    const legs = ladderLegs().filter((l) => l.companyId === c.id);
    return {
      company: {
        id: c.id, name: c.name, ticker: c.ticker, exchange: c.exchange, cik: c.cik, cgEntityId: c.cgEntityId, coverage: c.coverage, notes: c.notes,
      },
      reconciliation: rec,
      corrections: corr,
      coingecko: {
        entity: entity?.value ?? null,
        transactions: txs?.value ?? [],
        holdingChart: chart?.value ?? [],
        dataQuality: dataQualityNotes(entity?.value ?? null, txs?.value ?? [], chart?.value ?? [], now()),
        receipts: [entity?.receipt, txs?.receipt, chart?.receipt].filter(Boolean),
        tokenizedShares: c.tokenizedShares.map((t) => {
          const p = cgParsed<OnchainTokenPrice>("/onchain/networks/solana/tokens/{address}", t.mint);
          return { ...t, price: p?.value ?? null, receipt: p?.receipt ?? null };
        }),
      },
      onchain: snapshot,
      timeline: {
        lst: lstTimeline(c),
        validators: validatorSeries,
        kamino: kaminoSeries,
        disclosures: [
          ...(c.latestDisclosure ? [{ at: c.latestDisclosure.asOf, sol: c.latestDisclosure.sol, source: c.latestDisclosure.source, from: "filing" }] : []),
          ...(txs?.value ?? []).map((t) => ({ at: t.at.slice(0, 10), sol: t.balanceAfter, source: { label: "CoinGecko transaction", url: t.sourceUrl ?? "" }, from: "coingecko" })),
        ],
      },
      events: db.events({ companyId: c.id, limit: 200 }),
      ladder: { legs, undisclosed: undisclosedLoans([c]) },
      nextFiling: nextFiling(c),
      sources: {
        validators: c.validators.map((v) => ({ ...v, confidenceLabel: CONFIDENCE_LABEL[v.confidence] })),
        lsts: c.lsts.map((l) => ({ ...l, confidenceLabel: CONFIDENCE_LABEL[l.confidence] })),
        withdrawAuthorities: c.withdrawAuthorities.map((w) => ({ ...w, confidenceLabel: CONFIDENCE_LABEL[w.confidence] })),
        kamino: c.kamino.map((k) => ({ ...k, confidenceLabel: CONFIDENCE_LABEL[k.confidence] })),
        loans: c.loans,
        filingCalendar: c.filingCalendar,
        latestDisclosure: c.latestDisclosure,
      },
    };
  }

  function events(opts: { companyId?: string; limit?: number }): StEvent[] {
    return db.events(opts);
  }

  function corrections_() {
    const out: Correction[] = [];
    const notes: Array<{ companyId: string; notes: string[] }> = [];
    for (const c of companies) {
      const r = reconciliation(c);
      out.push(...r.corrections);
      const { entity, txs, chart } = cgFor(c);
      const q = dataQualityNotes(entity?.value ?? null, txs?.value ?? [], chart?.value ?? [], now());
      if (q.length) notes.push({ companyId: c.id, notes: q });
    }
    return { threshold: 0.05, corrections: out, dataQuality: notes };
  }

  function health(extra: Record<string, unknown> = {}) {
    return {
      ok: true,
      now: new Date(now()).toISOString(),
      lastChainSnapshot: db.getMeta("last_chain_snapshot"),
      lastCgPull: db.getMeta("last_cg_pull"),
      lastPricePull: db.getMeta("last_price_pull"),
      solPrice: solPrice(),
      lstHistory: companies.flatMap((c) =>
        c.lsts.map((l) => ({ symbol: l.symbol, rows: db.supplyChangeCount(l.mint), anchorUpdatedAt: db.supplyAnchor(l.mint)?.updatedAt ?? null })),
      ),
      commitments: db.commitments(3),
      ...extra,
    };
  }

  return { companies: companies_, company, ladder: ladder_, events, corrections: corrections_, health, solPrice };
}

export type Service = ReturnType<typeof createService>;
