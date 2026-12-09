import { describe, expect, it } from "vitest";
import { buildUrl, CgForbidden, CgRateLimited, createCg } from "../src/cg/client.ts";
import {
  dataQualityNotes,
  parseCompaniesByCoin,
  parseEntity,
  parseHoldingChart,
  parseOnchainToken,
  parseSimplePrice,
  parseTransactions,
} from "../src/cg/parse.ts";
import { cgConfig } from "../src/config.ts";
import { COMPANIES } from "../src/companies.ts";
import { sha256Hex } from "../src/util.ts";
import { fixture } from "./helpers.ts";

describe("CoinGecko public treasury parsing (responses recorded Dec 8 2026)", () => {
  it("joins the by-coin list to entity ids by symbol", () => {
    const p = parseCompaniesByCoin(fixture("cg/companies_solana.json"), fixture("cg/entities_companies.json"));
    expect(p.totalSol).toBeCloseTo(18_822_495.38, 2);
    const fwd = p.rows.find((r) => r.symbol === "FWDI.US")!;
    expect(fwd.entityId).toBe("forward-industries");
    expect(fwd.sol).toBe(8_727_694);
    expect(fwd.entryValueUsd).toBeNull(); // CoinGecko reports 0
    // Every registry company is joinable.
    for (const c of COMPANIES) expect(p.rows.find((r) => r.entityId === c.cgEntityId), c.id).toBeDefined();
  });

  it("parses an entity, treating 0/null cost as unknown", () => {
    const fwd = parseEntity(fixture("cg/entity_forward-industries.json"));
    expect(fwd).toMatchObject({ entityId: "forward-industries", sol: 8_727_694, mNav: 0.42, avgEntryUsd: null, figi: "BBG020WJG333" });
    expect(fwd.impliedShares! / 1e6).toBeCloseTo(76.29, 2);
    expect(fwd.change["30d"]).toBe(226_396);
    const upxi = parseEntity(fixture("cg/entity_upexi.json"));
    expect(upxi.avgEntryUsd).toBeCloseTo(149.71, 2);
  });

  it("parses transactions newest first with an implied price", () => {
    const txs = parseTransactions(fixture("cg/tx_forward-industries.json"));
    expect(txs[0]!.at.slice(0, 10)).toBe("2026-11-10");
    expect(txs[0]!.balanceAfter).toBe(8_727_694);
    expect(txs[0]!.valueUsd).toBeNull();
    const priced = txs.find((t) => t.valueUsd === 39_500_000)!;
    expect(priced.impliedPriceUsd!).toBeCloseTo(77.66, 2);
    for (let i = 1; i < txs.length; i++) expect(txs[i - 1]!.at >= txs[i]!.at).toBe(true);
  });

  it("flags the zero-USD holding_chart points", () => {
    const chart = parseHoldingChart(fixture("cg/chart_forward-industries.json"));
    expect(chart).toHaveLength(7);
    expect(chart.filter((p) => p.usd === null).map((p) => p.at.slice(0, 10))).toEqual(["2026-09-21", "2026-10-01", "2026-11-10"]);
    const entity = parseEntity(fixture("cg/entity_forward-industries.json"));
    const notes = dataQualityNotes(entity, parseTransactions(fixture("cg/tx_forward-industries.json")), chart, Date.parse("2026-12-09T00:00:00Z"));
    expect(notes.join(" ")).toMatch(/no average cost/);
    expect(notes.join(" ")).toMatch(/USD value of 0 for 3 point/);
  });

  it("notes stale entries", () => {
    const txs = parseTransactions(fixture("cg/tx_sol-strategies.json"));
    const notes = dataQualityNotes(parseEntity(fixture("cg/entity_sol-strategies.json")), txs, [], Date.parse("2026-12-09T00:00:00Z"));
    expect(notes.some((n) => /days old \(2026-03-31\)/.test(n))).toBe(true);
  });

  it("parses onchain token prices and simple prices", () => {
    const t = parseOnchainToken(fixture("cg/onchain_token_fwdi.json"));
    expect(t).toMatchObject({ mint: "FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz", symbol: "FWDI", cgCoinId: "forward-industries-inc-backpack-securities" });
    expect(t.priceUsd!).toBeCloseTo(2.9458, 4);
    const p = parseSimplePrice({ solana: { usd: 60.24, usd_24h_change: -2.5, last_updated_at: 1796731200 } });
    expect(p).toEqual({ usd: 60.24, change24h: -2.5, updatedAt: "2026-12-08T12:00:00.000Z" });
  });
});

function fakeFetch(responses: Array<{ status: number; body: string }>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const r = responses.shift() ?? { status: 200, body: "{}" };
    return new Response(r.body, { status: r.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("CoinGecko client", () => {
  const clock = () => {
    let t = 1_000_000;
    const slept: number[] = [];
    return { now: () => t, sleep: async (ms: number) => void (slept.push(ms), (t += ms)), slept };
  };

  it("picks Pro, Demo or keyless by env", () => {
    expect(cgConfig({ CG_API_KEY: "p" })).toMatchObject({ tier: "pro", base: "https://pro-api.coingecko.com/api/v3", keyHeader: "x-cg-pro-api-key" });
    expect(cgConfig({ CG_DEMO_KEY: "d" })).toMatchObject({ tier: "demo", base: "https://api.coingecko.com/api/v3", keyHeader: "x-cg-demo-api-key" });
    const pub = cgConfig({});
    expect(pub.tier).toBe("public");
    expect(pub.keyHeader).toBeNull();
    expect(pub.minGapMs).toBeGreaterThanOrEqual(8000);
    expect(pub.onchainBase).toBe("https://api.geckoterminal.com/api/v2");
  });

  it("keeps a receipt and keeps the key out of the URL", async () => {
    const body = JSON.stringify(fixture("cg/entity_forward-industries.json"));
    const { f, calls } = fakeFetch([{ status: 200, body }]);
    const c = clock();
    const cg = createCg(cgConfig({ CG_DEMO_KEY: "secret-demo" }), { fetch: f, now: c.now, sleep: c.sleep });
    const r = await cg.entity("forward-industries");
    expect(calls[0]!.headers["x-cg-demo-api-key"]).toBe("secret-demo");
    expect(r.receipt.url).toBe("https://api.coingecko.com/api/v3/public_treasury/forward-industries?holding_amount_change=7d,30d,90d&holding_change_percentage=7d,30d,90d");
    expect(r.receipt.url).not.toContain("secret");
    expect(r.receipt.endpoint).toBe("/public_treasury/{entity_id}");
    expect(r.receipt.bodySha256).toBe(sha256Hex(body));
    expect(r.receipt.fetchedAt).toBe(new Date(1_000_000).toISOString());
  });

  it("spaces keyless calls by at least 8 s and backs off on 429", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: "{}" }, { status: 429, body: "" }, { status: 200, body: "{}" }]);
    const c = clock();
    const cg = createCg(cgConfig({}), { fetch: f, now: c.now, sleep: c.sleep });
    await cg.simplePrice();
    await cg.simplePrice();
    expect(calls).toHaveLength(3);
    expect(c.slept[0]).toBeGreaterThanOrEqual(8000);
    expect(c.slept.some((ms) => ms >= 20_000)).toBe(true);
  });

  it("gives up after repeated 429s and surfaces 403s", async () => {
    const c = clock();
    const many = fakeFetch(Array.from({ length: 10 }, () => ({ status: 429, body: "" })));
    await expect(createCg(cgConfig({}), { fetch: many.f, now: c.now, sleep: c.sleep, maxRetries: 2 }).simplePrice()).rejects.toBeInstanceOf(CgRateLimited);
    const forbidden = fakeFetch([{ status: 403, body: JSON.stringify(fixture("cg/chart_upexi_max_403.json")) }]);
    await expect(createCg(cgConfig({}), { fetch: forbidden.f, now: c.now, sleep: c.sleep }).holdingChart("upexi")).rejects.toBeInstanceOf(CgForbidden);
  });

  it("sends onchain calls to GeckoTerminal without a key when keyless", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: JSON.stringify(fixture("cg/onchain_token_fwdi.json")) }]);
    const c = clock();
    await createCg(cgConfig({}), { fetch: f, now: c.now, sleep: c.sleep }).onchainToken("FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz");
    expect(calls[0]!.url).toBe("https://api.geckoterminal.com/api/v2/networks/solana/tokens/FWDtiB5fXHdVAewPqvHPL2dh4aBC1C6GacQbePoQXKjz");
  });

  it("builds query strings with literal commas", () => {
    expect(buildUrl("https://x", "/p", { a: "1,2", b: undefined, c: "" })).toBe("https://x/p?a=1,2");
  });
});
