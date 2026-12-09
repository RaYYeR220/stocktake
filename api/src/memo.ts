import { existsSync, readFileSync } from "node:fs";
import {
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type KeyPairSigner,
} from "@solana/kit";
import { getAddMemoInstruction } from "@solana-program/memo";
import type { Db } from "./db/db.ts";
import { canonicalJson, sha256Hex, sleep } from "./util.ts";

/** Fee payer needs at least this much to post one memo. */
export const MIN_MEMO_LAMPORTS = 20_000;

export function dayMemo(day: string, sha256: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`bad day ${day}`);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("bad sha256");
  return `stocktake:v1:day:${day}:sha256:${sha256}`;
}

/** The day's chain snapshots as canonical JSON (keys sorted), so anyone can re-hash an export. */
export function exportDay(rows: Array<{ company_id: string; at: string; epoch: number; payload: string }>, day: string): string {
  return canonicalJson({
    format: "stocktake.day.v1",
    day,
    snapshots: [...rows]
      .sort((a, b) => a.company_id.localeCompare(b.company_id) || a.at.localeCompare(b.at))
      .map((r) => ({ companyId: r.company_id, at: r.at, epoch: r.epoch, snapshot: JSON.parse(r.payload) as unknown })),
  });
}

export async function loadSigner(path: string): Promise<KeyPairSigner> {
  const bytes = Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]);
  return createKeyPairSignerFromBytes(bytes);
}

/** Posts an SPL Memo signed by the server key and waits (up to ~60 s) for confirmation. */
export async function postMemo(rpcUrl: string, signer: KeyPairSigner, text: string): Promise<string> {
  const rpc = createSolanaRpc(rpcUrl);
  const { value: latest } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
    (m) => appendTransactionMessageInstructions([getAddMemoInstruction({ memo: text, signers: [signer] })], m),
  );
  const tx = await signTransactionMessageWithSigners(msg);
  const sig = getSignatureFromTransaction(tx);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(tx), { encoding: "base64" }).send();
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    const { value } = await rpc.getSignatureStatuses([sig]).send();
    const st = value[0];
    if (st?.err) throw new Error(`memo tx failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
  }
  throw new Error(`memo tx not confirmed in time: ${sig}`);
}

export interface CommitDeps {
  db: Db;
  rpcUrl: string;
  keypairPath: string;
  log: (s: string) => void;
  getBalance: (address: string) => Promise<number>;
  post?: typeof postMemo;
}

/**
 * Hashes the day's snapshot export and posts the hash as a memo. Never throws:
 * a missing or unfunded key, or a failed send, is logged and recorded.
 */
export async function commitDay(day: string, deps: CommitDeps): Promise<{ status: string; sha256: string | null; signature: string | null }> {
  const rows = deps.db.snapshotsForDay(day);
  if (rows.length === 0) {
    deps.log(`commit ${day}: no snapshots, skipped`);
    return { status: "empty", sha256: null, signature: null };
  }
  const sha = sha256Hex(exportDay(rows, day));
  const memo = dayMemo(day, sha);
  const existing = deps.db.commitment("day", day);
  if (existing?.status === "posted" && existing.sha256 === sha) return { status: "posted", sha256: sha, signature: existing.tx_sig };
  const record = (status: string, sig: string | null, note: string | null) =>
    deps.db.upsertCommitment({ kind: "day", day, sha256: sha, memo, tx_sig: sig, status, note, at: new Date().toISOString() });

  if (!deps.keypairPath || !existsSync(deps.keypairPath)) {
    deps.log(`commit ${day}: no server keypair at SERVER_KEYPAIR_PATH, memo not posted (sha256 ${sha.slice(0, 12)}…)`);
    record("skipped_no_key", null, "no keypair");
    return { status: "skipped_no_key", sha256: sha, signature: null };
  }
  try {
    const signer = await loadSigner(deps.keypairPath);
    const lamports = await deps.getBalance(signer.address);
    if (lamports < MIN_MEMO_LAMPORTS) {
      deps.log(`commit ${day}: server key ${signer.address} holds ${lamports} lamports, memo not posted`);
      record("skipped_unfunded", null, `${lamports} lamports`);
      return { status: "skipped_unfunded", sha256: sha, signature: null };
    }
    const sig = await (deps.post ?? postMemo)(deps.rpcUrl, signer, memo);
    deps.log(`commit ${day}: memo posted ${sig}`);
    record("posted", sig, null);
    return { status: "posted", sha256: sha, signature: sig };
  } catch (e) {
    deps.log(`commit ${day}: memo failed: ${(e as Error).message}`);
    record("failed", null, (e as Error).message.slice(0, 300));
    return { status: "failed", sha256: sha, signature: null };
  }
}
