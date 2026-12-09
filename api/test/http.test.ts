import { describe, expect, it } from "vitest";
import { parseEntity, parseHoldingChart, parseOnchainToken, parseTransactions } from "../src/cg/parse.ts";
import { openDb } from "../src/db/db.ts";
import { detectLstSupplyChanges } from "../src/events.ts";
import { createApp, eventsRss } from "../src/http.ts";
import { createService } from "../src/service.ts";
import { flattenSnapshot } from "../src/snapshot.ts";
import { company, fixture, forwardSnapshot, stkeSnapshot } from "./helpers.ts";

const FWD_MINT = "cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm";
const NOW = Date.parse("2026-12-09T01:00:00Z");

function seededApp() {
  const db = openDb(":memory:");
  for (const s of [forwardSnapshot("2026-12-09T00:40:00.000Z"), stkeSnapshot("2026-12-09T00:40:00.000Z")]) db.insertSnapshot(s, flattenSnapshot(s));
  const receipt = (endpoint: string) => ({ id: endpoint.length.toString(16).padStart(4, "0"), endpoint, url: `https://api.coingecko.com/api/v3${endpoint}`, fetchedAt: "2026-12-08T13:15:00.000Z", bodySha256: "f".repeat(64) });
  for (const [entity, file] of [["forward-industries", "forward-industries"], ["sol-strategies", "sol-strategies"], ["upexi", "upexi"], ["defi-dev", "defi-dev"]] as const) {
    db.insertCg("/public_treasury/{entity_id}", entity, receipt(`/public_treasury/${entity}`), "{}", parseEntity(fixture(`cg/entity_${file}.json`)));
    db.insertCg("/public_treasury/{entity_id}/transaction_history", entity, receipt(`/public_treasury/${entity}/transaction_history`), "{}", parseTransactions(fixture(`cg/tx_${file}.json`)));
  }
  db.insertCg("/public_treasury/{entity_id}/{coin_id}/holding_chart", "forward-industries", receipt("/chart"), "{}", parseHoldingChart(fixture("cg/chart_forward-industries.json")));
  db.insertCg("/simple/price", null, receipt("/simple/price"), "{}", { usd: 59.93, change24h: -1.2, updatedAt: "2026-12-09T00:59:00.000Z" });
  db.insertCg("/onchain/networks/solana/tokens/{address}", "FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz", receipt("/onchain"), "{}", parseOnchainToken(fixture("cg/onchain_token_fwdi.json")));
  // A short fwdSOL history: 3.8M on Nov 9, a big redemption, then the Dec 8 deposit.
  const t = (iso: string) => Date.parse(iso) / 1000;
  const rows = [
    { signature: "s1", slot: 470_000_000, block_time: t("2026-11-01T00:00:00Z"), delta: 100_000 },
    { signature: "s2", slot: 474_000_000, block_time: t("2026-11-20T10:00:00Z"), delta: -2_900_000 },
    { signature: "s3", slot: 479_100_000, block_time: t("2026-12-08T22:04:00Z"), delta: 1_800_000 },
  ];
  rows.forEach((r, i) => db.insertSupplyChange({ mint: FWD_MINT, signature: r.signature, slot: r.slot, block_time: r.block_time, delta_raw: String(BigInt(r.delta) * 1_000_000_000n), kind: r.delta > 0 ? "mint" : "burn", ord: i }));
  db.setSupplyAnchor(FWD_MINT, "2722613860929761", 479_192_769, Date.parse("2026-09-01T00:00:00Z"));
  const svc = createService(db, undefined, () => NOW);
  const series = [
    { at: "2026-11-01T00:00:00.000Z", supply: 3_822_613.86 },
    { at: "2026-11-20T10:00:00.000Z", supply: 922_613.86 },
    { at: "2026-12-08T22:04:00.000Z", supply: 2_722_613.86, signature: "s3" },
  ];
  db.insertEvents(detectLstSupplyChanges(company("forward"), FWD_MINT, series));
  return { app: createApp(svc, { publicUrl: "http://127.0.0.1:8081", healthExtra: () => ({ coingeckoTier: "public" }) }), db };
}

describe("HTTP API", () => {
  const { app } = seededApp();
  const get = async (path: string) => {
    const r = await app.request(path);
    return { status: r.status, type: r.headers.get("content-type") ?? "", body: r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text() };
  };

  it("GET /v1/health", async () => {
    const r = await get("/v1/health");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, coingeckoTier: "public", solPrice: { usd: 59.93 } });
    expect(r.body.lstHistory.find((x: { symbol: string }) => x.symbol === "fwdSOL").rows).toBe(3);
  });

  it("GET /v1/companies", async () => {
    const r = await get("/v1/companies");
    const fwd = r.body.companies.find((c: { id: string }) => c.id === "forward");
    expect(fwd).toMatchObject({ ticker: "FWDI", reportedSol: 8_727_694, reportedFrom: "filing", coingeckoSol: 8_727_694, nextFiling: { form: "10-K", daysUntil: 20 } });
    expect(fwd.verifiablePct).toBeCloseTo(0.331, 3);
    expect(fwd.lastEvent.kind).toBe("lst_supply_change");
    const upxi = r.body.companies.find((c: { id: string }) => c.id === "upexi");
    expect(upxi.verifiablePct).toBeNull();
    expect(r.body.companies.length).toBeGreaterThanOrEqual(11);
  });

  it("GET /v1/company/forward", async () => {
    const r = await get("/v1/company/forward");
    expect(r.status).toBe(200);
    const b = r.body;
    expect(b.reconciliation.observed.verifiableSol).toBeCloseTo(2_891_130.44, 1);
    // Nov 9 close of the history is 3,822,614 fwdSOL; at today's rate that is ~4.06M SOL.
    expect(b.reconciliation.deltaSinceDisclosure.observedThen).toBeCloseTo(3_822_613.86 * 1.0618951, -1);
    expect(b.timeline.lst[0].daily.find((d: { day: string }) => d.day === "2026-11-20").supply).toBeCloseTo(922_613.86, 1);
    expect(b.timeline.lst[0].bigMoves).toHaveLength(3);
    expect(b.timeline.validators[0].active[0].value).toBeCloseTo(2_699_356.66, 1);
    expect(b.coingecko.dataQuality.join(" ")).toMatch(/USD value of 0/);
    expect(b.coingecko.receipts).toHaveLength(3);
    expect(b.coingecko.tokenizedShares[0].price.priceUsd).toBeCloseTo(2.9458, 3);
    expect(b.events[0].sentence).toMatch(/fwdSOL supply rose/);
    expect(b.ladder.legs.map((l: { group: string }) => l.group)).toEqual(expect.arrayContaining(["forward-erebor", "forward-galaxy"]));
    expect(b.sources.withdrawAuthorities[0].confidenceLabel).toBe("company-branded LST or validator");
    expect(b.nextFiling).toMatchObject({ form: "10-K", deadline: "2026-12-29" });
  });

  it("finds companies by ticker and 404s unknown ones", async () => {
    expect((await get("/v1/company/FWDI")).status).toBe(200);
    expect((await get("/v1/company/nope")).status).toBe(404);
  });

  it("GET /v1/ladder?price=", async () => {
    const r = await get("/v1/ladder?price=50");
    expect(r.status).toBe(200);
    expect(r.body.at.priceUsd).toBe(50);
    expect(r.body.at.byCompany.forward.totalSol).toBeGreaterThan(4_114_000);
    expect(r.body.at.triggered.some((l: { group: string }) => l.group.startsWith("kamino:"))).toBe(true);
    expect(r.body.grid).toHaveLength(37);
    expect(r.body.undisclosed.some((u: { loanId: string }) => u.loanId === "upexi-bitgo")).toBe(true);
    expect((await get("/v1/ladder?price=abc")).status).toBe(400);
    expect((await get("/v1/ladder")).body.at).toBeNull();
  });

  it("GET /v1/events and /v1/events.rss", async () => {
    const e = await get("/v1/events?company=forward&limit=5");
    expect(e.body.events.map((x: { sentence: string }) => x.sentence.split(" ")[2])).toEqual(["rose", "fell"]);
    const rss = await get("/v1/events.rss");
    expect(rss.type).toMatch(/application\/rss\+xml/);
    expect(rss.body).toMatch(/^<\?xml/);
    expect(rss.body).toMatch(/<title>fwdSOL supply rose 194\.\d% in 24 h \(922,614 → 2,722,614\): SOL entered Forward&#39;s|<title>fwdSOL supply rose/);
    expect(rss.body).toMatch(/<guid isPermaLink="false">stocktake-/);
  });

  it("links RSS items to the site's company page when a site URL is set", () => {
    const ev = { id: "abc", companyId: "forward", sentence: "fwdSOL supply fell. More.", at: "2026-12-05T00:32:00Z", kind: "lst_supply", confidenceLabel: "company-branded", accounts: [] };
    const xml = eventsRss([ev as never], "https://api.example", "https://site.example");
    expect(xml).toContain("<link>https://site.example/c/forward#event-abc</link>");
    expect(xml).toContain("<link>https://site.example</link>");
    expect(eventsRss([ev as never], "https://api.example")).toContain("<link>https://api.example/v1/company/forward#event-abc</link>");
  });

  it("GET /v1/corrections", async () => {
    const r = await get("/v1/corrections");
    const ids = r.body.corrections.map((c: { companyId: string }) => c.companyId);
    expect(ids).toEqual(expect.arrayContaining(["sol-strategies", "upexi"]));
    expect(ids).not.toContain("forward");
    expect(r.body.dataQuality.find((d: { companyId: string }) => d.companyId === "forward").notes.length).toBeGreaterThan(0);
  });
});
