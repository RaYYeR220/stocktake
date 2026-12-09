import { API_URL } from "@/lib/api";

// Same-origin relay for the freshness line: the API's proxy sends its CORS header twice,
// which browsers reject, so the page asks this route instead of the API directly.
export const revalidate = 30;

export async function GET() {
  try {
    const r = await fetch(`${API_URL}/v1/health`, { next: { revalidate: 30 }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const h = (await r.json()) as { lastChainSnapshot: string | null; lastCgPull: string | null; lastPricePull: string | null };
    return Response.json({ ok: true, lastChainSnapshot: h.lastChainSnapshot, lastCgPull: h.lastCgPull, lastPricePull: h.lastPricePull, readAt: new Date().toISOString() });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 502 });
  }
}
