import { createHash } from "node:crypto";
import { getBase58Decoder } from "@solana/kit";

export const LAMPORTS_PER_SOL = 1_000_000_000;
export const U64_MAX = 18446744073709551615n;

const b58 = getBase58Decoder();

/** Base58 text of a 32-byte public key slice. */
export function pubkeyAt(buf: Uint8Array, offset: number): string {
  return b58.decode(buf.subarray(offset, offset + 32));
}

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

export function lamportsToSol(l: bigint | number): number {
  return Number(l) / LAMPORTS_PER_SOL;
}

export function rawToUi(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

export function sha256Hex(text: string | Uint8Array): string {
  return createHash("sha256").update(text).digest("hex");
}

export function accountUrl(address: string): string {
  return `https://solscan.io/account/${address}`;
}

export function txUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}`;
}

/** "3JD3…FrXf" style short form for sentences. */
export function shortAddr(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export function fmtSol(sol: number): string {
  const abs = Math.abs(sol);
  if (abs >= 1_000_000) return `${(sol / 1_000_000).toFixed(2)}M SOL`;
  if (abs >= 10_000) return `${Math.round(sol).toLocaleString("en-US")} SOL`;
  return `${sol.toLocaleString("en-US", { maximumFractionDigits: 2 })} SOL`;
}

export function fmtUsd(usd: number): string {
  const abs = Math.abs(usd);
  if (abs >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
  return `$${usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function fmtPct(p: number, digits = 1): string {
  return `${(p * 100).toFixed(digits)}%`;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Stable JSON: object keys sorted at every level, so equal data hashes equally. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (typeof v === "bigint") return v.toString();
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
    }
    return v;
  });
}

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
