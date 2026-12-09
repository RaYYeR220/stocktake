"use client";

import { useMemo, useRef, useState } from "react";
import { day, fmt } from "@/lib/format";

export interface ReconChartProps {
  symbol: string;
  rate: number;
  daily: Array<{ day: string; supply: number }>;
  disclosures: Array<{ at: string; sol: number; from: "filing" | "coingecko" }>;
  moves: Array<{ at: string; out: boolean }>;
  deadline: { form: string; date: string } | null;
  verifiedFrom: string | null;
}

/**
 * Reported holdings as steps against SOL at the company-branded pool (daily supply at today's pool
 * rate). One series each, labelled on the line; a crosshair reads any day.
 */
export default function ReconChart(p: ReconChartProps) {
  const W = 760, H = 280, pt = 18, pb = 30;
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const g = useMemo(() => {
    const t0 = Date.parse(p.daily[0].day);
    const last = Date.parse(p.daily[p.daily.length - 1].day);
    const t1 = Math.max(last, p.deadline ? Date.parse(p.deadline.date) : last) + 4 * 86_400_000;
    const X = (iso: string) => ((Date.parse(iso.slice(0, 10)) - t0) / (t1 - t0)) * W;
    const disc = [...p.disclosures].sort((a, b) => a.at.localeCompare(b.at));
    const ymax = Math.max(...disc.map((d) => d.sol), ...p.daily.map((d) => d.supply * p.rate)) * 1.12;
    const Y = (v: number) => pt + (1 - v / ymax) * (H - pt - pb);
    const pts = p.daily.map((d) => [X(d.day), Y(d.supply * p.rate)] as const);
    const cut = p.verifiedFrom ? X(p.verifiedFrom) : null;
    const reportedAt = (iso: string) => {
      let v: (typeof disc)[number] | null = null;
      for (const d of disc) if (d.at.slice(0, 10) <= iso.slice(0, 10)) v = d;
      return v;
    };
    // step line of the latest reported figure: the one in effect at the start, then each new one
    const first = p.daily[0].day;
    const inRange = disc.filter((d) => d.at.slice(0, 10) > first);
    let lastV: number | null = reportedAt(first)?.sol ?? inRange[0]?.sol ?? null;
    let step = lastV !== null ? `M0,${Y(lastV).toFixed(1)}` : "";
    for (const d of inRange) {
      const x = X(d.at);
      step += `L${x.toFixed(1)},${Y(lastV ?? d.sol).toFixed(1)}L${x.toFixed(1)},${Y(d.sol).toFixed(1)}`;
      lastV = d.sol;
    }
    const xEnd = X(p.daily[p.daily.length - 1].day);
    if (lastV !== null) step += `L${xEnd.toFixed(1)},${Y(lastV).toFixed(1)}`;
    const ticks = Array.from({ length: 4 }, (_, i) => ((i + 1) * ymax) / 4.6);
    const months: string[] = [];
    const d0 = new Date(t0);
    for (let m = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); m.getTime() < t1; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) months.push(m.toISOString().slice(0, 10));
    return { X, Y, pts, cut, step, xEnd, lastV, ticks, months, reportedAt, ymax };
  }, [p]);

  const area = (from: number, to: number) => {
    const sel = g.pts.filter(([x]) => x >= from && x <= to);
    if (sel.length < 2) return "";
    return `M${sel[0][0]},${g.Y(0)}` + sel.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join("") + `L${sel[sel.length - 1][0]},${g.Y(0)}Z`;
  };
  const line = g.pts.filter(([x]) => g.cut === null || x >= g.cut).map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const lastPt = g.pts[g.pts.length - 1];

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    g.pts.forEach(([px], i) => {
      if (Math.abs(px - x) < Math.abs(g.pts[best][0] - x)) best = i;
    });
    setHover(best);
  };
  const hv = hover !== null ? p.daily[hover] : null;
  const hRep = hv ? g.reportedAt(hv.day) : null;
  const hx = hover !== null ? g.pts[hover][0] : 0;

  return (
    <div className="chart">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Reported SOL as steps against SOL at the ${p.symbol} pool, ${day(p.daily[0].day)} to ${day(p.daily[p.daily.length - 1].day)}. The table below lists the values.`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id="unv" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" stroke="#efebe3" strokeOpacity=".26" strokeWidth="1.5" />
          </pattern>
        </defs>
        {g.ticks.map((v) => (
          <g key={v}>
            <line x1="0" x2={W} y1={g.Y(v)} y2={g.Y(v)} stroke="#efebe3" strokeOpacity=".06" />
            <text x="2" y={g.Y(v) - 5}>
              {(v / 1e6).toFixed(1)}M SOL
            </text>
          </g>
        ))}
        {g.cut !== null ? <path d={area(0, g.cut)} fill="url(#unv)" /> : null}
        <path d={area(g.cut ?? 0, W)} fill="#efebe3" fillOpacity=".14" />
        <path d={line} fill="none" stroke="#efebe3" strokeWidth="1.5" />
        <path d={g.step} fill="none" stroke="#efebe3" strokeOpacity=".85" strokeWidth="1.5" />
        {g.lastV !== null && p.deadline ? (
          <path d={`M${g.xEnd},${g.Y(g.lastV)}L${g.X(p.deadline.date)},${g.Y(g.lastV)}`} fill="none" stroke="#efebe3" strokeOpacity=".5" strokeDasharray="3 3" />
        ) : null}
        {g.lastV !== null ? (
          <text x={g.xEnd - 6} y={g.Y(g.lastV) - 9} textAnchor="end" style={{ fill: "#efebe3" }}>
            Reported {fmt(g.lastV)} SOL
          </text>
        ) : null}
        <text x={lastPt[0] + 6} y={lastPt[1] - 6} style={{ fill: "#efebe3" }}>
          {fmt(p.daily[p.daily.length - 1].supply * p.rate)}
        </text>
        {g.cut !== null ? (
          <text x={Math.max(4, g.cut / 2 - 90)} y={g.Y(0) - 10} style={{ fill: "#efebe3" }}>
            history before {day(p.verifiedFrom!)} unverified
          </text>
        ) : null}
        {p.moves.map((m) => (
          <line key={m.at} x1={g.X(m.at)} x2={g.X(m.at)} y1={g.Y(0) + 4} y2={g.Y(0) + 11} stroke="#6fd3f2" strokeWidth="1.4" />
        ))}
        {p.deadline ? (
          <g>
            <line x1={g.X(p.deadline.date)} x2={g.X(p.deadline.date)} y1={pt} y2={g.Y(0)} stroke="#efebe3" strokeOpacity=".45" />
            <text x={g.X(p.deadline.date) - 6} y={pt + 10} textAnchor="end">
              {p.deadline.form} due {day(p.deadline.date)}
            </text>
          </g>
        ) : null}
        <line x1="0" x2={W} y1={g.Y(0)} y2={g.Y(0)} stroke="#efebe3" strokeOpacity=".2" />
        {g.months.map((d) => (
          <text key={d} x={g.X(d)} y={H - 8}>
            {day(d)}
          </text>
        ))}
        {hv ? (
          <g pointerEvents="none">
            <line x1={hx} x2={hx} y1={pt} y2={g.Y(0)} stroke="#efebe3" strokeOpacity=".35" />
            <circle cx={hx} cy={g.pts[hover!][1]} r="4" fill="#0e0d0b" stroke="#efebe3" strokeWidth="1.5" />
          </g>
        ) : null}
      </svg>
      {hv ? (
        <div className="tip" style={{ left: `${(hx / W) * 100}%` }}>
          <b>{day(hv.day)}</b>
          <br />
          {p.symbol} pool: <b>{fmt(hv.supply * p.rate)}</b> SOL ({fmt(hv.supply)} {p.symbol})
          <br />
          Reported then: <b>{hRep ? fmt(hRep.sol) : "—"}</b>
          {hRep ? ` (${hRep.from === "filing" ? "filing" : "CoinGecko"}, ${day(hRep.at)})` : ""}
          {p.verifiedFrom && hv.day < p.verifiedFrom ? <><br />unverified history</> : null}
        </div>
      ) : null}
    </div>
  );
}
