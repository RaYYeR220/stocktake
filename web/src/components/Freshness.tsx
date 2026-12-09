"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ago, utc } from "@/lib/format";
import { DataByCg } from "./Cg";

interface Props {
  api: string;
  lastChainSnapshot: string | null;
  lastCgPull: string | null;
  /** False when the page was rendered from the build-time snapshot. */
  live: boolean;
  readAt: string;
  /** Chain read the page's data reflects; a newer read on the API refreshes the page. */
  pageChainAt?: string | null;
}

/** The proof line: how old the chain read and the CoinGecko pull are, polled every minute. */
export default function Freshness({ api, lastChainSnapshot, lastCgPull, live, readAt, pageChainAt }: Props) {
  const router = useRouter();
  const [h, setH] = useState({ chain: lastChainSnapshot, cg: lastCgPull });
  const [down, setDown] = useState<string | null>(live ? null : readAt);
  const [now, setNow] = useState<number | null>(null);
  const refreshed = useRef(0);

  useEffect(() => {
    setNow(Date.now());
    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { lastChainSnapshot: string | null; lastCgPull: string | null };
        if (!alive) return;
        setH({ chain: j.lastChainSnapshot, cg: j.lastCgPull });
        setDown(null);
        // A newer chain read than the one on screen: pull the regenerated page.
        if (pageChainAt && j.lastChainSnapshot && Date.parse(j.lastChainSnapshot) > Date.parse(pageChainAt) + 60_000 && Date.now() - refreshed.current > 180_000) {
          refreshed.current = Date.now();
          router.refresh();
        }
      } catch {
        if (alive) setDown((d) => d ?? new Date().toISOString());
      }
    };
    poll();
    const id = setInterval(poll, 60_000);
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      alive = false;
      clearInterval(id);
      clearInterval(tick);
    };
  }, [api, pageChainAt, router]);

  const t = now ?? Date.parse(readAt);
  const rel = (iso: string | null) => (now === null ? (iso ? utc(iso) : "never") : ago(iso, t));
  return (
    <span className="fresh" aria-live="polite">
      <span className={`live${down ? " stale" : ""}`} aria-hidden="true" />
      {down ? (
        <span className="stale-note">
          {live ? `Live API not answering since ${utc(down)}.` : `Live API did not answer; showing the snapshot of ${utc(readAt)}.`} Last chain read {rel(h.chain)}
        </span>
      ) : (
        <span>
          Chain read {rel(h.chain)} · CoinGecko {rel(h.cg)}
        </span>
      )}
      <span aria-hidden="true">·</span>
      <DataByCg />
    </span>
  );
}
