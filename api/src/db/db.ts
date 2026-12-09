import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Receipt } from "../cg/client.ts";
import type { StEvent } from "../events.ts";
import type { CompanySnapshot, MetricRow } from "../snapshot.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS chain_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id TEXT NOT NULL, at TEXT NOT NULL, epoch INTEGER NOT NULL,
  metric TEXT NOT NULL, account TEXT NOT NULL, value REAL NOT NULL, confidence TEXT
);
CREATE INDEX IF NOT EXISTS chain_snapshots_q ON chain_snapshots(company_id, metric, at);
CREATE TABLE IF NOT EXISTS snapshot_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id TEXT NOT NULL, at TEXT NOT NULL, epoch INTEGER NOT NULL, payload TEXT NOT NULL,
  UNIQUE(company_id, at)
);
CREATE INDEX IF NOT EXISTS snapshot_docs_q ON snapshot_docs(company_id, at);
CREATE TABLE IF NOT EXISTS cg_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL, entity_id TEXT, url TEXT NOT NULL, fetched_at TEXT NOT NULL,
  body_sha256 TEXT NOT NULL, receipt_id TEXT NOT NULL, raw TEXT NOT NULL, parsed TEXT
);
CREATE INDEX IF NOT EXISTS cg_snapshots_q ON cg_snapshots(endpoint, entity_id, fetched_at);
CREATE TABLE IF NOT EXISTS lst_supply_changes (
  mint TEXT NOT NULL, signature TEXT NOT NULL, slot INTEGER NOT NULL, block_time INTEGER,
  delta_raw TEXT NOT NULL, kind TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (mint, signature)
);
CREATE INDEX IF NOT EXISTS lst_supply_changes_slot ON lst_supply_changes(mint, slot);
CREATE TABLE IF NOT EXISTS supply_anchors (
  mint TEXT PRIMARY KEY, supply_raw TEXT NOT NULL, slot INTEGER NOT NULL, since_ms INTEGER NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_at ON events(at);
CREATE TABLE IF NOT EXISTS commitments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL, day TEXT NOT NULL, sha256 TEXT NOT NULL, memo TEXT NOT NULL,
  tx_sig TEXT, status TEXT NOT NULL, note TEXT, at TEXT NOT NULL,
  UNIQUE(kind, day)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export interface SupplyChangeRow {
  mint: string;
  signature: string;
  slot: number;
  block_time: number | null;
  delta_raw: string;
  kind: string;
  ord: number;
}

export interface CgSnapshotRow {
  id: number;
  endpoint: string;
  entity_id: string | null;
  url: string;
  fetched_at: string;
  body_sha256: string;
  receipt_id: string;
  raw: string;
  parsed: string | null;
}

export interface CommitmentRow {
  id: number;
  kind: string;
  day: string;
  sha256: string;
  memo: string;
  tx_sig: string | null;
  status: string;
  note: string | null;
  at: string;
}

type Param = string | number | null;

export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  const all = <T>(sql: string, ...p: Param[]) => db.prepare(sql).all(...p) as T[];
  const one = <T>(sql: string, ...p: Param[]) => db.prepare(sql).get(...p) as T | undefined;
  const run = (sql: string, ...p: Param[]) => db.prepare(sql).run(...p);
  const tx = <T>(fn: () => T): T => {
    db.exec("BEGIN");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };

  return {
    raw: db,
    close: () => db.close(),

    insertSnapshot(s: CompanySnapshot, rows: MetricRow[]) {
      tx(() => {
        run(`INSERT OR REPLACE INTO snapshot_docs (company_id, at, epoch, payload) VALUES (?,?,?,?)`, s.companyId, s.at, s.epoch, JSON.stringify(s));
        const st = db.prepare(`INSERT INTO chain_snapshots (company_id, at, epoch, metric, account, value, confidence) VALUES (?,?,?,?,?,?,?)`);
        for (const r of rows) st.run(s.companyId, s.at, s.epoch, r.metric, r.account, r.value, r.confidence);
      });
    },
    latestSnapshot(companyId: string, beforeAt?: string): CompanySnapshot | null {
      const r = beforeAt
        ? one<{ payload: string }>(`SELECT payload FROM snapshot_docs WHERE company_id = ? AND at < ? ORDER BY at DESC LIMIT 1`, companyId, beforeAt)
        : one<{ payload: string }>(`SELECT payload FROM snapshot_docs WHERE company_id = ? ORDER BY at DESC LIMIT 1`, companyId);
      return r ? (JSON.parse(r.payload) as CompanySnapshot) : null;
    },
    /** Earliest snapshot at or after `at`. */
    snapshotAtOrAfter(companyId: string, at: string): CompanySnapshot | null {
      const r = one<{ payload: string }>(`SELECT payload FROM snapshot_docs WHERE company_id = ? AND at >= ? ORDER BY at ASC LIMIT 1`, companyId, at);
      return r ? (JSON.parse(r.payload) as CompanySnapshot) : null;
    },
    snapshotsForDay(day: string): Array<{ company_id: string; at: string; epoch: number; payload: string }> {
      const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      return all(`SELECT company_id, at, epoch, payload FROM snapshot_docs WHERE at >= ? AND at < ? ORDER BY company_id, at`, `${day}T00:00:00`, `${next}T00:00:00`);
    },
    lastSnapshotAt(): string | null {
      return one<{ at: string }>(`SELECT MAX(at) AS at FROM snapshot_docs`)?.at ?? null;
    },
    metricSeries(companyId: string, metric: string, account: string, sinceAt: string): Array<{ at: string; value: number }> {
      return all(`SELECT at, value FROM chain_snapshots WHERE company_id = ? AND metric = ? AND account = ? AND at >= ? ORDER BY at`, companyId, metric, account, sinceAt);
    },

    insertCg(endpoint: string, entityId: string | null, receipt: Receipt, raw: string, parsed: unknown) {
      run(
        `INSERT INTO cg_snapshots (endpoint, entity_id, url, fetched_at, body_sha256, receipt_id, raw, parsed) VALUES (?,?,?,?,?,?,?,?)`,
        endpoint, entityId, receipt.url, receipt.fetchedAt, receipt.bodySha256, receipt.id, raw, parsed === undefined ? null : JSON.stringify(parsed),
      );
    },
    latestCg(endpoint: string, entityId: string | null = null): CgSnapshotRow | null {
      return (
        (entityId === null
          ? one<CgSnapshotRow>(`SELECT * FROM cg_snapshots WHERE endpoint = ? AND entity_id IS NULL ORDER BY fetched_at DESC, id DESC LIMIT 1`, endpoint)
          : one<CgSnapshotRow>(`SELECT * FROM cg_snapshots WHERE endpoint = ? AND entity_id = ? ORDER BY fetched_at DESC, id DESC LIMIT 1`, endpoint, entityId)) ?? null
      );
    },
    lastCgPullAt(): string | null {
      return one<{ at: string | null }>(`SELECT MAX(fetched_at) AS at FROM cg_snapshots WHERE endpoint = '/public_treasury/{entity_id}'`)?.at ?? null;
    },

    knownSupplySignatures(mint: string): Set<string> {
      return new Set(all<{ signature: string }>(`SELECT signature FROM lst_supply_changes WHERE mint = ?`, mint).map((r) => r.signature));
    },
    insertSupplyChange(r: SupplyChangeRow) {
      run(
        `INSERT OR IGNORE INTO lst_supply_changes (mint, signature, slot, block_time, delta_raw, kind, ord) VALUES (?,?,?,?,?,?,?)`,
        r.mint, r.signature, r.slot, r.block_time, r.delta_raw, r.kind, r.ord,
      );
    },
    supplyChanges(mint: string): SupplyChangeRow[] {
      return all(`SELECT * FROM lst_supply_changes WHERE mint = ? AND kind IN ('mint','burn','mixed') ORDER BY slot, ord`, mint);
    },
    supplyChangeCount(mint: string): number {
      return one<{ n: number }>(`SELECT COUNT(*) AS n FROM lst_supply_changes WHERE mint = ?`, mint)!.n;
    },
    setSupplyAnchor(mint: string, supplyRaw: string, slot: number, sinceMs: number) {
      run(
        `INSERT INTO supply_anchors (mint, supply_raw, slot, since_ms, updated_at) VALUES (?,?,?,?,?)
         ON CONFLICT(mint) DO UPDATE SET supply_raw = excluded.supply_raw, slot = excluded.slot,
           since_ms = MIN(supply_anchors.since_ms, excluded.since_ms), updated_at = excluded.updated_at`,
        mint, supplyRaw, slot, sinceMs, new Date().toISOString(),
      );
    },
    supplyAnchor(mint: string): { supplyRaw: bigint; slot: number; sinceMs: number; updatedAt: string } | null {
      const r = one<{ supply_raw: string; slot: number; since_ms: number; updated_at: string }>(`SELECT * FROM supply_anchors WHERE mint = ?`, mint);
      return r ? { supplyRaw: BigInt(r.supply_raw), slot: r.slot, sinceMs: r.since_ms, updatedAt: r.updated_at } : null;
    },

    /** Inserts events that are not stored yet; returns the new ones. */
    insertEvents(events: StEvent[]): StEvent[] {
      const fresh: StEvent[] = [];
      tx(() => {
        for (const e of events) {
          const r = run(`INSERT OR IGNORE INTO events (id, company_id, kind, at, payload) VALUES (?,?,?,?,?)`, e.id, e.companyId, e.kind, e.at, JSON.stringify(e));
          if (Number(r.changes) > 0) fresh.push(e);
        }
      });
      return fresh;
    },
    events(opts: { companyId?: string; limit?: number } = {}): StEvent[] {
      const limit = opts.limit ?? 100;
      const rows = opts.companyId
        ? all<{ payload: string }>(`SELECT payload FROM events WHERE company_id = ? ORDER BY at DESC LIMIT ?`, opts.companyId, limit)
        : all<{ payload: string }>(`SELECT payload FROM events ORDER BY at DESC LIMIT ?`, limit);
      return rows.map((r) => JSON.parse(r.payload) as StEvent);
    },

    upsertCommitment(c: Omit<CommitmentRow, "id">) {
      run(
        `INSERT INTO commitments (kind, day, sha256, memo, tx_sig, status, note, at) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(kind, day) DO UPDATE SET sha256 = excluded.sha256, memo = excluded.memo, tx_sig = excluded.tx_sig,
           status = excluded.status, note = excluded.note, at = excluded.at`,
        c.kind, c.day, c.sha256, c.memo, c.tx_sig, c.status, c.note, c.at,
      );
    },
    commitment(kind: string, day: string): CommitmentRow | null {
      return one<CommitmentRow>(`SELECT * FROM commitments WHERE kind = ? AND day = ?`, kind, day) ?? null;
    },
    commitments(limit = 30): CommitmentRow[] {
      return all(`SELECT * FROM commitments ORDER BY day DESC LIMIT ?`, limit);
    },

    getMeta(key: string): string | null {
      return one<{ value: string }>(`SELECT value FROM meta WHERE key = ?`, key)?.value ?? null;
    },
    setMeta(key: string, value: string) {
      run(`INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value);
    },
  };
}

export type Db = ReturnType<typeof openDb>;
