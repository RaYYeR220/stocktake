import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db/db.ts";
import { commitDay, dayMemo, exportDay } from "../src/memo.ts";
import { flattenSnapshot } from "../src/snapshot.ts";
import { sha256Hex } from "../src/util.ts";
import { forwardSnapshot, stkeSnapshot } from "./helpers.ts";

function seeded() {
  const db = openDb(":memory:");
  for (const s of [forwardSnapshot("2026-12-08T10:00:00.000Z"), forwardSnapshot("2026-12-08T11:00:00.000Z"), stkeSnapshot("2026-12-08T10:00:00.000Z"), forwardSnapshot("2026-12-09T00:00:00.000Z")]) {
    db.insertSnapshot(s, flattenSnapshot(s));
  }
  return db;
}

describe("db", () => {
  it("stores snapshots and metric rows", () => {
    const db = seeded();
    expect(db.latestSnapshot("forward")!.at).toBe("2026-12-09T00:00:00.000Z");
    expect(db.latestSnapshot("forward", "2026-12-09T00:00:00.000Z")!.at).toBe("2026-12-08T11:00:00.000Z");
    expect(db.snapshotsForDay("2026-12-08")).toHaveLength(3);
    const s = db.metricSeries("forward", "lst_supply", "cPQPBN7WubB3zyQDpzTK2ormx1BMdAym9xkrYUJsctm", "2026-12-01");
    expect(s).toHaveLength(3);
    expect(s[0]!.value).toBeCloseTo(2_722_613.86, 2);
    expect(db.metricSeries("sol-strategies", "kamino_ltv", "2qEaRfGQW11DacNqrWtN5s3db7pzag9ZbmBckATZFujh", "2026-12-01")[0]!.value).toBeCloseTo(0.675, 3);
  });

  it("inserts events once", () => {
    const db = openDb(":memory:");
    const e = { id: "e1", kind: "lst_supply_change", companyId: "forward", at: "2026-12-08T22:04:00Z" } as never;
    expect(db.insertEvents([e])).toHaveLength(1);
    expect(db.insertEvents([e])).toHaveLength(0);
    expect(db.events({ companyId: "forward" })).toHaveLength(1);
  });

  it("keeps CoinGecko receipts", () => {
    const db = openDb(":memory:");
    db.insertCg("/simple/price", null, { id: "r1", endpoint: "/simple/price", url: "u", fetchedAt: "2026-12-09T00:00:00Z", bodySha256: "h" }, "{}", { usd: 60 });
    expect(db.latestCg("/simple/price")).toMatchObject({ receipt_id: "r1", body_sha256: "h", parsed: '{"usd":60}' });
  });
});

describe("daily memo commitment", () => {
  it("formats the memo", () => {
    expect(dayMemo("2026-12-08", "a".repeat(64))).toBe(`stocktake:v1:day:2026-12-08:sha256:${"a".repeat(64)}`);
    expect(() => dayMemo("Dec 8", "a".repeat(64))).toThrow();
  });

  it("hashes an export that does not depend on row order", () => {
    const rows = seeded().snapshotsForDay("2026-12-08");
    const a = exportDay(rows, "2026-12-08");
    expect(exportDay([...rows].reverse(), "2026-12-08")).toBe(a);
    expect(JSON.parse(a)).toMatchObject({ format: "stocktake.day.v1", day: "2026-12-08" });
  });

  const logs: string[] = [];
  const log = (s: string) => logs.push(s);

  it("skips with a log line when the key is missing", async () => {
    const db = seeded();
    const r = await commitDay("2026-12-08", { db, rpcUrl: "x", keypairPath: "", log, getBalance: async () => 0 });
    expect(r.status).toBe("skipped_no_key");
    expect(r.sha256).toBe(sha256Hex(exportDay(db.snapshotsForDay("2026-12-08"), "2026-12-08")));
    expect(db.commitment("day", "2026-12-08")!.status).toBe("skipped_no_key");
    expect(logs.at(-1)).toMatch(/no server keypair/);
  });

  function keyFile() {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);
    const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
    const path = join(mkdtempSync(join(tmpdir(), "stocktake-")), "key.json");
    writeFileSync(path, JSON.stringify([...seed, ...pub]));
    return path;
  }

  it("skips an unfunded key and posts with a funded one", async () => {
    const db = seeded();
    const path = keyFile();
    expect((await commitDay("2026-12-08", { db, rpcUrl: "x", keypairPath: path, log, getBalance: async () => 0 })).status).toBe("skipped_unfunded");
    const posted: string[] = [];
    const r = await commitDay("2026-12-08", {
      db, rpcUrl: "x", keypairPath: path, log, getBalance: async () => 1_000_000,
      post: async (_u, _s, text) => (posted.push(text), "5ig"),
    });
    expect(r).toMatchObject({ status: "posted", signature: "5ig" });
    expect(posted[0]).toBe(dayMemo("2026-12-08", r.sha256!));
    expect(db.commitment("day", "2026-12-08")).toMatchObject({ status: "posted", tx_sig: "5ig" });
  });

  it("never throws when posting fails, and skips empty days", async () => {
    const db = seeded();
    const r = await commitDay("2026-12-08", {
      db, rpcUrl: "x", keypairPath: keyFile(), log, getBalance: async () => 1_000_000,
      post: async () => { throw new Error("blockhash expired"); },
    });
    expect(r.status).toBe("failed");
    expect((await commitDay("2026-01-01", { db, rpcUrl: "x", keypairPath: "", log, getBalance: async () => 0 })).status).toBe("empty");
  });
});
