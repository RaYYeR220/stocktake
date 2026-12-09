import { describe, expect, it } from "vitest";
import { createCg } from "../src/cg/client.ts";
import { createRpc } from "../src/chain/rpc.ts";
import { COMPANIES } from "../src/companies.ts";
import { cgConfig } from "../src/config.ts";
import { openDb } from "../src/db/db.ts";
import { createRecorder } from "../src/recorder.ts";
import { fixture } from "./helpers.ts";

/** A fake RPC that answers from the recorded fixtures. */
function fixtureRpc() {
  const stake = fixture("rpc/stake_forward.json").result;
  const accounts: Record<string, unknown> = {
    "2iZHumJq19hyCYkD3xFoZ6dbiFbJ5nqbwALMdJBYQsJa": fixture("rpc/pool_fwdsol.json").result.value,
    Gfj8Zfvwfb7Jw38GLBHHkCUpgonB477gPKK75KvRt4s4: fixture("rpc/vlist_fwdsol.json").result.value,
    "2qEaRfGQW11DacNqrWtN5s3db7pzag9ZbmBckATZFujh": fixture("kamino/obligation.json").result.value,
  };
  let supply = "2722613860929761";
  const f = (async (_u: string, init?: RequestInit) => {
    const b = JSON.parse(String(init!.body));
    const ok = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: b.id, result }));
    switch (b.method) {
      case "getEpochInfo":
        return ok(fixture("rpc/epoch.json").result);
      case "getProgramAccounts":
        return ok(b.params[1].filters[0].memcmp.bytes === "3JD3jMmnR6g88qff2WZ3cMHJRjJMUk9yVZtmYTYeFrXf" ? stake : []);
      case "getTokenSupply":
        return ok({ context: { slot: 1 }, value: { amount: b.params[0] === "cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm" ? supply : "1000000000", decimals: 9, uiAmountString: "" } });
      case "getAccountInfo":
        return ok({ context: { slot: 1 }, value: accounts[b.params[0]] ?? null });
      case "getMultipleAccounts":
        return ok({ context: { slot: 1 }, value: fixture("kamino/reserves.json").result.value });
      default:
        throw new Error(b.method);
    }
  }) as unknown as typeof fetch;
  return { rpc: createRpc("http://rpc", { fetch: f, sleep: async () => {} }), setSupply: (s: string) => (supply = s) };
}

describe("recorder.chainSnapshot", () => {
  it("snapshots watched companies, records metrics and detects moves between runs", async () => {
    const db = openDb(":memory:");
    const { rpc, setSupply } = fixtureRpc();
    const logs: string[] = [];
    let t = Date.parse("2026-12-09T00:00:00Z");
    const recorder = createRecorder({ rpc, cg: createCg(cgConfig({})), db, companies: COMPANIES, log: (s) => logs.push(s), now: () => t });
    const first = await recorder.chainSnapshot();
    expect(first.snapshots).toBe(4);
    const fwd = db.latestSnapshot("forward")!;
    expect(fwd.validators[0]!.accounts).toBe(428);
    expect(fwd.lsts[0]!.pool!.totalSol).toBeCloseTo(2_891_130.44, 1);
    expect(db.latestSnapshot("sol-strategies")!.kamino[0]!.liquidationPriceUsd).toBeCloseTo(50.56, 1);
    expect(logs.some((l) => /not backfilled yet/.test(l))).toBe(true);
    expect(db.getMeta("last_chain_snapshot")).toBe("2026-12-09T00:00:00.000Z");

    // An hour later fwdSOL supply is down 10%: the snapshot series catches it without a backfill.
    t += 3_600_000;
    setSupply("2450352474836785");
    const second = await recorder.chainSnapshot();
    const lst = second.events.filter((e) => e.kind === "lst_supply_change");
    expect(lst).toHaveLength(1);
    expect(lst[0]!.sentence).toMatch(/^fwdSOL supply fell 10\.0% in 1 h/);
    expect(db.events({ companyId: "forward" })).toHaveLength(1);
  });
});
