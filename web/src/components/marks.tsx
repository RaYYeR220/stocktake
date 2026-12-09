// Small marks shared by every page: the area-true square (reported outline, verified fill,
// upper bound dotted), the confidence swatches and the event lane glyph.

import type { Confidence } from "@/lib/types";

const INK = "#efebe3";
const CY = "#6fd3f2";
const GOLD = Math.PI * (3 - Math.sqrt(5));

export const CONF_WORD: Record<Confidence, string> = {
  published: "published",
  branded: "company-branded",
  third_party: "third-party label",
  inferred: "inferred",
};

/**
 * The company as a square whose area is what it reported. The filled square inside, anchored
 * bottom-left, is SOL verified on chain; the dotted square is the upper bound and may spill past
 * the outline. Reported-only companies get a dashed outline.
 */
export function AreaSquare({
  size = 40,
  reported,
  verified,
  upper,
  conf = "branded",
  reportedOnly = false,
  title,
  pad = true,
}: {
  pad?: boolean;
  size?: number;
  reported: number | null;
  verified: number | null;
  upper: number | null;
  conf?: Confidence;
  reportedOnly?: boolean;
  title?: string;
}) {
  const S = size;
  // leave room above and to the right only when the upper bound spills past the outline
  const m = pad || ((upper ?? 0) > (reported ?? 0) && !reportedOnly) ? Math.round(S * 0.42) : 2;
  const W = S + m;
  const y0 = m; // the outline sits bottom-left, leaving room to spill up and right
  const rep = reported ?? 0;
  const side = (x: number) => (rep > 0 ? S * Math.sqrt(Math.max(0, x) / rep) : 0);
  const ub = Math.min(side(upper ?? 0), S + m - 1);
  const vf = Math.min(side(verified ?? 0), S);
  return (
    <svg width={W} height={W} viewBox={`0 0 ${W} ${W}`} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {reportedOnly || rep <= 0 ? (
        <rect x={0.5} y={y0 + 0.5} width={S - 1} height={S - 1} fill="none" stroke={INK} strokeOpacity={0.42} strokeDasharray="3 3" />
      ) : (
        <>
          {vf > 0 ? <rect x={1} y={y0 + S - vf} width={vf - 1} height={vf - 1} fill={INK} fillOpacity={conf === "published" ? 1 : 0.72} /> : null}
          {ub > 0.5 ? <rect x={0.5} y={y0 + S - ub + 0.5} width={ub - 1} height={ub - 1} fill="none" stroke={INK} strokeOpacity={0.7} strokeDasharray="1 2" /> : null}
          <rect x={0.5} y={y0 + 0.5} width={S - 1} height={S - 1} fill="none" stroke={INK} />
        </>
      )}
    </svg>
  );
}

/** One swatch per confidence level: colour is never the only carrier, the word goes beside it. */
export function ConfSwatch({ level, size = 10 }: { level: Confidence | "reported_only" | "unattributed"; size?: number }) {
  const s = size;
  if (level === "published") return <svg width={s} height={s} aria-hidden="true"><rect width={s} height={s} fill={INK} /></svg>;
  if (level === "branded") return <svg width={s} height={s} aria-hidden="true"><rect width={s} height={s} fill={INK} fillOpacity={0.72} /></svg>;
  if (level === "third_party")
    return (
      <svg width={s} height={s} aria-hidden="true">
        <defs>
          <pattern id={`h${s}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="4" stroke={INK} strokeWidth="1.5" />
          </pattern>
        </defs>
        <rect width={s} height={s} fill={`url(#h${s})`} />
      </svg>
    );
  if (level === "inferred") return <svg width={s} height={s} aria-hidden="true"><rect x={0.5} y={0.5} width={s - 1} height={s - 1} fill="none" stroke={INK} strokeDasharray="1 2" /></svg>;
  if (level === "unattributed") return <svg width={s} height={s} aria-hidden="true"><rect x={0.5} y={0.5} width={s - 1} height={s - 1} fill="none" stroke={INK} strokeOpacity={0.35} /></svg>;
  return <svg width={s} height={s} aria-hidden="true"><rect x={0.5} y={0.5} width={s - 1} height={s - 1} fill="none" stroke={INK} strokeOpacity={0.42} strokeDasharray="3 2" /></svg>;
}

/** A 120px lane: grains leave through the gate (dir 1), come back (dir -1), or a separate account appears (0). */
export function Lane({ dir, inferred = false, w = 120, h = 28 }: { dir: 1 | -1 | 0; inferred?: boolean; w?: number; h?: number }) {
  const y = h / 2, gx = 46;
  const grains: React.ReactNode[] = [];
  for (let i = 0; i < 26; i++) {
    const q = Math.sqrt((i + 0.5) / 26) * 8, a = i * GOLD;
    grains.push(<rect key={`g${i}`} x={(10 + q * Math.cos(a) - 0.7).toFixed(1)} y={(y + q * Math.sin(a) - 0.7).toFixed(1)} width="1.4" height="1.4" fill={INK} fillOpacity=".75" />);
  }
  if (dir === 0) {
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <line x1="18" y1={y} x2={w} y2={y} stroke={INK} strokeOpacity=".14" />
        {grains}
        <line x1={gx} y1={y - 13} x2={gx} y2={y - 5} stroke={INK} strokeOpacity=".6" />
        <line x1={gx} y1={y + 5} x2={gx} y2={y + 13} stroke={INK} strokeOpacity=".6" />
        <circle cx={86} cy={y} r={10} fill="none" stroke={INK} strokeOpacity={inferred ? 0.8 : 0.5} strokeDasharray={inferred ? "1.2 2.6" : undefined} />
      </svg>
    );
  }
  const streaks: React.ReactNode[] = [];
  for (let i = 0; i < 9; i++) {
    const x = dir > 0 ? 54 + i * 7.4 : 22 + i * 2.6;
    const yy = y + (((i * 37) % 7) - 3) * (dir > 0 ? 0.5 + i * 0.12 : 0.35);
    const L = dir > 0 ? 3 + i * 0.35 : 3.5;
    if (dir < 0 && x > gx - 4) continue;
    streaks.push(<line key={`s${i}`} x1={x.toFixed(1)} y1={yy.toFixed(1)} x2={(x + L).toFixed(1)} y2={yy.toFixed(1)} stroke={CY} strokeWidth="1.1" />);
  }
  if (dir < 0)
    for (let i = 0; i < 7; i++) {
      const x = 56 + i * 9, yy = y + (((i * 29) % 5) - 2) * 0.9;
      streaks.push(<line key={`r${i}`} x1={x} y1={yy} x2={x + 4} y2={yy} stroke={CY} strokeOpacity={(0.85 - i * 0.1).toFixed(2)} strokeWidth="1.1" />);
    }
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <line x1="18" y1={y} x2={w} y2={y} stroke={INK} strokeOpacity=".14" />
      {grains}
      <line x1={gx} y1={y - 13} x2={gx} y2={y - 5} stroke={CY} />
      <line x1={gx} y1={y + 5} x2={gx} y2={y + 13} stroke={CY} />
      {streaks}
    </svg>
  );
}
