import "server-only";
import snapshot from "@/snapshot/data.json";
import type { CompaniesResponse, CompanyDetail, CorrectionsResponse, Health, LadderResponse, StEvent } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://stocktake.34-179-213-203.sslip.io").replace(/\/$/, "");

/** Where a payload came from: the live API, or the snapshot saved at build time. */
export interface Origin {
  live: boolean;
  /** When the payload was read: the request time for live data, the snapshot time otherwise. */
  readAt: string;
}

export interface Loaded<T> {
  data: T;
  origin: Origin;
}

interface Snapshot {
  fetchedAt: string;
  health: Health;
  companies: CompaniesResponse;
  ladder: LadderResponse;
  events: { events: StEvent[] };
  corrections: CorrectionsResponse;
  company: Record<string, CompanyDetail>;
}

const SNAP = snapshot as unknown as Snapshot;
export const SNAPSHOT_AT = SNAP.fetchedAt;

async function load<T>(path: string, fallback: () => T | undefined): Promise<Loaded<T> | null> {
  try {
    const res = await fetch(API_URL + path, { next: { revalidate: 60 }, signal: AbortSignal.timeout(9000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { data: (await res.json()) as T, origin: { live: true, readAt: new Date().toISOString() } };
  } catch {
    const data = fallback();
    return data === undefined ? null : { data, origin: { live: false, readAt: SNAP.fetchedAt } };
  }
}

function must<T>(x: Loaded<T> | null): Loaded<T> {
  if (!x) throw new Error("Stocktake API returned nothing and no snapshot covers this request");
  return x;
}

export const getHealth = async () => must(await load<Health>("/v1/health", () => SNAP.health));
export const getCompanies = async () => must(await load<CompaniesResponse>("/v1/companies", () => SNAP.companies));
export const getLadder = async () => must(await load<LadderResponse>("/v1/ladder", () => SNAP.ladder));
export const getEvents = async () => must(await load<{ events: StEvent[] }>("/v1/events?limit=200", () => SNAP.events));
export const getCorrections = async () => must(await load<CorrectionsResponse>("/v1/corrections", () => SNAP.corrections));
export const getCompany = (id: string) => load<CompanyDetail>(`/v1/company/${encodeURIComponent(id)}`, () => SNAP.company[id]);

/** Ids known to the snapshot, used to prerender every company page at build time. */
export const snapshotCompanyIds = () => SNAP.companies.companies.map((c) => c.id);

/** The weakest origin of several payloads, for the page's freshness notice. */
export function combine(...origins: Origin[]): Origin {
  const stale = origins.find((o) => !o.live);
  return stale ?? origins[0];
}
