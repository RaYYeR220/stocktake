import { compact, usd } from "@/lib/format";
import { poolState, type Pool } from "@/lib/ladder";

const INK = "#efebe3", CY = "#6fd3f2", MUTED = "#958f84";

/** The waterline at the live price, frozen: each collateral pool hangs at its trigger zone. */
export default function LadderMini({ ps, price, names }: { ps: Pool[]; price: number; names: Record<string, string> }) {
  const W = 600, H = 250, top = 34, floor = H - 30;
  const trig = ps.flatMap((p) => p.legs.map((l) => l.triggerPriceUsd));
  const pmax = Math.max(price, ...trig) * 1.08, pmin = Math.min(...trig) * 0.82;
  const y = (p: number) => top + ((pmax - p) / (pmax - pmin)) * (floor - top);
  const sum = ps.reduce((s, p) => s + p.sol, 0);
  const x0 = 8, avail = W - 16 - 110, fill = 0.56, gap = ps.length > 1 ? (avail * (1 - fill)) / (ps.length - 1) : 0;
  let x = x0;
  const wy = y(price);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Collateral pools against SOL at ${usd(price)}: ` + ps.map((p) => `${p.name} ${compact(p.sol)} SOL, ${poolState(p, price) === "held" ? "held" : poolState(p, price) === "soft" ? "margin call" : "a lender may sell"}`).join("; ")}>
      <defs>
        <pattern id="lm-h" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke={CY} strokeOpacity=".55" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect x="0" y={wy} width={W} height={floor - wy} fill={CY} fillOpacity=".05" />
      {ps.map((p) => {
        const w = Math.max(5, avail * fill * (p.sol / sum));
        const px = x;
        x += w + gap;
        const yt = y(p.legs[0].triggerPriceUsd), yb = Math.max(yt + 8, y(p.legs[p.legs.length - 1].triggerPriceUsd));
        const st = poolState(p, price);
        const dash = p.inferred ? "3 3" : undefined;
        const dy = st === "hard" ? floor - yb : 0;
        return (
          <g key={p.group}>
            {st !== "hard" ? <line x1={px + w / 2} x2={px + w / 2} y1={0} y2={yt} stroke={INK} strokeOpacity=".16" /> : null}
            <rect x={px} y={yt + dy} width={w} height={yb - yt} rx={Math.min(6, w / 3)} fill={st === "hard" ? CY : st === "soft" ? "url(#lm-h)" : "#0e0d0b"} stroke={st === "held" ? INK : CY} strokeDasharray={dash} />
            <text x={px} y={yb + dy + 15} fill={INK} fontSize="11.5">
              {p.name.replace(" (onchain lending protocol)", "").replace(" Digital LLC", "")}
            </text>
            <text x={px} y={yb + dy + 29} fill={MUTED} fontSize="11">
              {compact(p.sol)} · {usd(p.legs[0].triggerPriceUsd)}
              {p.inferred ? " · inferred" : ""}
            </text>
            <text x={px} y={yb + dy + 43} fill={MUTED} fontSize="11">
              {names[p.companyId] ?? ""}
            </text>
          </g>
        );
      })}
      <line x1="0" x2={W} y1={wy} y2={wy} stroke={INK} strokeWidth="1.5" />
      <text x={W} y={wy - 8} textAnchor="end" fill={INK} fontSize="12.5">
        SOL {usd(price)} · CoinGecko
      </text>
      <path d={`M0 ${floor - 6}V${floor}H${W}V${floor - 6}`} fill="none" stroke={INK} strokeOpacity=".5" />
    </svg>
  );
}
