// Share-card helpers. Fonts are fetched when a card is rendered (Gambetta from Fontshare, Hanken
// Grotesk from Google Fonts): their files are never stored in this repository.

import { compact, fmt, short } from "./format";
import type { ReplayModel } from "./replay";

export const OG_SIZE = { width: 1200, height: 630 };
export const INK = "#efebe3", MUTED = "#958f84", GROUND = "#0e0d0b", CY = "#6fd3f2";

async function ttfFrom(cssUrl: string, ua?: string): Promise<ArrayBuffer | null> {
  try {
    const css = await (await fetch(cssUrl, { headers: ua ? { "User-Agent": ua } : {}, next: { revalidate: 86400 } })).text();
    const m = /url\(['"]?([^'")]+\.ttf)['"]?\)/.exec(css);
    if (!m) return null;
    const url = m[1].startsWith("//") ? "https:" + m[1] : m[1];
    const r = await fetch(url, { next: { revalidate: 86400 } });
    return r.ok ? await r.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export async function ogFonts() {
  const [g, h4, h5] = await Promise.all([
    ttfFrom("https://api.fontshare.com/v2/css?f[]=gambetta@500&display=swap"),
    ttfFrom("https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400", "Mozilla/4.0"),
    ttfFrom("https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@500", "Mozilla/4.0"),
  ]);
  const fonts: Array<{ name: string; data: ArrayBuffer; weight: 400 | 500; style: "normal" }> = [];
  if (g) fonts.push({ name: "Gambetta", data: g, weight: 500, style: "normal" });
  if (h4) fonts.push({ name: "Hanken", data: h4, weight: 400, style: "normal" });
  if (h5) fonts.push({ name: "Hanken", data: h5, weight: 500, style: "normal" });
  return fonts;
}

const GOLD = Math.PI * (3 - Math.sqrt(5));
const svgUri = (s: string) => `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;

/**
 * The out-and-back object frozen at its live state: the pool's grains now, a dashed ghost of the
 * pool before the first move, the gate, and streaks in the lane for the last move's direction.
 */
export function grainObject(m: ReplayModel, W: number, H: number, cx: number, cy: number, Rmax: number) {
  const start = m.moments[0].supply, now = m.now.supply;
  const nStart = Math.round(start / m.unit), nNow = Math.round(now / m.unit);
  const maxN = Math.max(nStart, nNow, ...m.moments.filter((x) => x.kind === "move").map((x) => Math.round((x.to ?? 0) / m.unit)));
  const c = Rmax / Math.sqrt(maxN);
  const R0 = c * Math.sqrt(nStart), R1 = c * Math.sqrt(nNow);
  const gd = Rmax + 150;
  const lastMove = [...m.moments].reverse().find((x) => x.kind === "move");
  const out = lastMove ? (lastMove.to ?? 0) < (lastMove.from ?? 0) : true;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  s += `<circle cx="${cx}" cy="${cy}" r="${R0 + 2}" fill="none" stroke="${INK}" stroke-opacity=".34" stroke-dasharray="3 4"/>`;
  for (let i = 0; i < nNow; i++) {
    const r = c * Math.sqrt(i + 0.5), a = i * GOLD;
    s += `<rect x="${(cx + r * Math.cos(a) - 1).toFixed(1)}" y="${(cy + r * Math.sin(a) - 1).toFixed(1)}" width="2" height="2" fill="${INK}" fill-opacity=".74"/>`;
  }
  // lane and gate
  s += `<path d="M${cx + R1 + 8} ${cy} L${cx + gd - 10} ${cy}" stroke="${INK}" stroke-opacity=".14"/>`;
  s += `<path d="M${cx + gd + 10} ${cy} C${cx + gd + 160} ${cy} ${W - 160} ${cy + 26} ${W + 20} ${cy + 34}" stroke="${INK}" stroke-opacity=".14" fill="none"/>`;
  s += `<path d="M${cx + gd} ${cy - 10} V${cy - 27} M${cx + gd} ${cy + 10} V${cy + 27}" stroke="${CY}" stroke-width="1.4"/>`;
  // streaks in the lane: leaving (spreading out to the right) or arriving (converging on the gate)
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const n = 260;
  for (let i = 0; i < n; i++) {
    const q = rnd();
    const x = out ? cx + gd + 14 + q * (W - cx - gd) : cx + R1 + 14 + q * (gd - R1 - 20);
    const spread = out ? 3 + q * 30 : 3 + (1 - q) * 6;
    const y = cy + (out ? q * 26 : 0) + (rnd() - 0.5) * 2 * spread;
    const L = 3 + q * 5;
    s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}h${L.toFixed(1)}" stroke="${CY}" stroke-opacity="${(0.5 + 0.45 * rnd()).toFixed(2)}" stroke-width="1.2"/>`;
  }
  // inferred accounts as dotted outlines to the left
  let off = 0;
  for (const mk of m.moments.filter((x) => x.mark)) {
    const r = c * Math.sqrt(mk.mark!.sol / m.rate / m.unit);
    s += `<circle cx="${cx - R0 - 48 - r - off}" cy="${cy}" r="${r}" fill="none" stroke="${INK}" stroke-opacity=".6" stroke-dasharray="1.4 3.6"/>`;
    off += 2 * r + 20;
  }
  s += "</svg>";
  return { uri: svgUri(s), R0, R1, gd, out, lastMove };
}

export function areaSquareSvg(reported: number | null, verified: number | null, upper: number | null, reportedOnly: boolean, S = 300) {
  const m = Math.round(S * 0.3), W = S + m;
  const rep = reported ?? 0;
  const side = (x: number) => (rep > 0 ? S * Math.sqrt(Math.max(0, x) / rep) : 0);
  const ub = Math.min(side(upper ?? 0), W - 2), vf = Math.min(side(verified ?? 0), S);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}" viewBox="0 0 ${W} ${W}">`;
  if (reportedOnly || rep <= 0) s += `<rect x="1" y="${m + 1}" width="${S - 2}" height="${S - 2}" fill="none" stroke="${INK}" stroke-opacity=".45" stroke-dasharray="8 7" stroke-width="2"/>`;
  else {
    if (vf > 0) s += `<rect x="2" y="${m + S - vf}" width="${vf - 2}" height="${vf - 2}" fill="${INK}" fill-opacity=".72"/>`;
    if (ub > 1) s += `<rect x="1" y="${m + S - ub + 1}" width="${ub - 2}" height="${ub - 2}" fill="none" stroke="${INK}" stroke-opacity=".7" stroke-dasharray="2 5" stroke-width="2"/>`;
    s += `<rect x="1" y="${m + 1}" width="${S - 2}" height="${S - 2}" fill="none" stroke="${INK}" stroke-width="2"/>`;
  }
  return { uri: svgUri(s + "</svg>"), W };
}

export { compact, fmt, short };

export const siteHost = () => (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.NEXT_PUBLIC_SITE_URL || "stocktake").replace(/^https?:\/\//, "");

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const utcShort = (iso: string) => {
  const d = new Date(iso);
  return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
};

/** The B1 share card: the pool's moves as one sentence over the frozen object. */
export function MovesCard({ m }: { m: ReplayModel }) {
  const W = 1200, H = 630, cx = 470, cy = 418, Rmax = 118;
  const g = grainObject(m, W, H, cx, cy, Rmax);
  const lm = g.lastMove;
  return (
    <div style={{ width: W, height: H, display: "flex", position: "relative", background: GROUND, color: INK, fontFamily: "Hanken" }}>
      <img src={g.uri} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }} alt="" />
      <div style={{ position: "absolute", left: 0, right: 0, top: 46, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ fontSize: 18, color: MUTED }}>
          {`Stocktake · ${m.symbol}, ${m.companyShort}'s company-branded stake pool · 1 grain = ${fmt(m.unit)} ${m.symbol}`}
        </div>
        <div style={{ marginTop: 14, fontFamily: "Gambetta", fontSize: 50, letterSpacing: "-0.035em", lineHeight: 1.06, textAlign: "center", maxWidth: 1140 }}>{`${m.story.chain}.`}</div>
        {m.story.filingLine ? <div style={{ fontFamily: "Gambetta", fontSize: 50, letterSpacing: "-0.035em", lineHeight: 1.04, color: MUTED }}>{m.story.filingLine}</div> : null}
      </div>
      <div style={{ position: "absolute", left: cx - g.R0 * 0.72 - 290, top: cy - g.R0 * 0.72 - 60, width: 280, display: "flex", flexDirection: "column", alignItems: "flex-end", fontSize: 16 }}>
        <div style={{ color: INK }}>{`${m.moments[0].chipDate} · ${fmt(m.moments[0].supply)} ${m.symbol}`}</div>
        <div style={{ color: MUTED }}>before the moves, dashed</div>
      </div>
      <div style={{ position: "absolute", left: cx + g.gd - 110, top: cy - 104, width: 220, display: "flex", flexDirection: "column", alignItems: "center", fontSize: 16, color: MUTED }}>
        <div>withdraw authority</div>
        <div style={{ color: INK }}>{short(m.gate.address)}</div>
        <div>{m.gate.confidenceLabel}</div>
      </div>
      {lm ? (
        <div style={{ position: "absolute", left: cx + g.gd + 30, top: cy + 46, display: "flex", flexDirection: "column", fontSize: 16 }}>
          <div style={{ color: CY }}>{`${lm.when} · ${(lm.to ?? 0) < (lm.from ?? 0) ? "−" : "+"}${fmt(Math.abs((lm.to ?? 0) - (lm.from ?? 0)))} ${m.symbol}`}</div>
          <div style={{ color: MUTED }}>{`now ${fmt(m.now.supply)} ${m.symbol} = ${fmt(m.now.sol)} SOL`}</div>
        </div>
      ) : null}
      <div style={{ position: "absolute", left: 48, right: 48, bottom: 30, display: "flex", justifyContent: "space-between", fontSize: 17, color: MUTED }}>
        <div style={{ display: "flex" }}>
          <span style={{ color: INK }}>Data by CoinGecko API</span>
          <span style={{ marginLeft: 8 }}>{`· ${siteHost()}`}</span>
        </div>
        <div>{`Chain read ${utcShort(m.now.at)}`}</div>
      </div>
    </div>
  );
}

/** A company card: the area-true square and the three numbers. */
export function CompanyCard(p: { name: string; ticker: string; reported: number | null; reportedFrom: string; verified: number | null; upper: number | null; reportedOnly: boolean; line: string; chainAt: string | null }) {
  const sq = areaSquareSvg(p.reported, p.verified, p.upper, p.reportedOnly, 300);
  return (
    <div style={{ width: 1200, height: 630, display: "flex", background: GROUND, color: INK, fontFamily: "Hanken", padding: "56px 64px", position: "relative" }}>
      <div style={{ display: "flex", flexDirection: "column", width: 640 }}>
        <div style={{ fontSize: 20, color: MUTED }}>{`Stocktake · ${p.ticker}`}</div>
        <div style={{ marginTop: 12, fontFamily: "Gambetta", fontSize: 72, letterSpacing: "-0.04em", lineHeight: 1 }}>{p.name}</div>
        <div style={{ marginTop: 26, fontSize: 25, lineHeight: 1.35, color: "#efebe3d0" }}>{p.line}</div>
        <div style={{ marginTop: 34, display: "flex", gap: 40 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 17, color: MUTED }}>{`Reported (${p.reportedFrom})`}</span>
            <span style={{ fontSize: 34 }}>{p.reported != null ? fmt(p.reported) : "not published"}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 17, color: MUTED }}>Verifiable on chain</span>
            <span style={{ fontSize: 34 }}>{p.reportedOnly ? "not checkable" : fmt(p.verified ?? 0)}</span>
          </div>
        </div>
      </div>
      <img src={sq.uri} width={sq.W} height={sq.W} style={{ position: "absolute", right: 70, top: 70 }} alt="" />
      <div style={{ position: "absolute", right: 70, top: 470, width: sq.W, display: "flex", fontSize: 15, color: MUTED }}>
        {p.reportedOnly ? "dashed: reported, nothing published to check" : "outline: reported · fill: verifiable · dotted: upper bound"}
      </div>
      <div style={{ position: "absolute", left: 64, right: 64, bottom: 34, display: "flex", justifyContent: "space-between", fontSize: 17, color: MUTED }}>
        <div style={{ display: "flex" }}>
          <span style={{ color: INK }}>Data by CoinGecko API</span>
          <span style={{ marginLeft: 8 }}>{`· ${siteHost()}`}</span>
        </div>
        <div>{p.chainAt ? `Chain read ${utcShort(p.chainAt)}` : "Reported figures only"}</div>
      </div>
    </div>
  );
}

/** Plain text card for pages without their own object. */
export function TextCard({ kicker, title, line }: { kicker: string; title: string; line: string }) {
  return (
    <div style={{ width: 1200, height: 630, display: "flex", flexDirection: "column", justifyContent: "space-between", background: GROUND, color: INK, fontFamily: "Hanken", padding: "56px 64px" }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 20, color: MUTED }}>{kicker}</div>
        <div style={{ marginTop: 16, fontFamily: "Gambetta", fontSize: 76, letterSpacing: "-0.04em", lineHeight: 1.02, maxWidth: 1000 }}>{title}</div>
        <div style={{ marginTop: 28, fontSize: 26, lineHeight: 1.4, color: "#efebe3d0", maxWidth: 980 }}>{line}</div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 17, color: MUTED }}>
        <div style={{ display: "flex" }}>
          <span style={{ color: INK }}>Data by CoinGecko API</span>
          <span style={{ marginLeft: 8 }}>{`· ${siteHost()}`}</span>
        </div>
        <div>Stocktake</div>
      </div>
    </div>
  );
}
