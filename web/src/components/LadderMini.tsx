import { compact, usd } from "@/lib/format";
import { poolState, type Pool } from "@/lib/ladder";

const INK = "#efebe3", CY = "#6fd3f2", MUTED = "#958f84";

const shortName = (p: Pool) =>
  p.name.startsWith("Kamino obligation") ? p.name.replace("Kamino obligation ", "Kamino ") : p.name.replace(" (onchain lending protocol)", "").replace(" Digital LLC", "").replace(" Bank", "");

/** The waterline at the live price, frozen: one column per collateral pool, each slab over its trigger zone. */
export default function LadderMini({ ps, price, names }: { ps: Pool[]; price: number; names: Record<string, string> }) {
  const W = 600, H = 300, top = 30, floor = 196;
  const trig = ps.flatMap((p) => p.legs.map((l) => l.triggerPriceUsd));
  const pmax = Math.max(price, ...trig) * 1.08, pmin = Math.min(20, Math.min(...trig) * 0.8);
  const y = (p: number) => top + ((pmax - p) / (pmax - pmin)) * (floor - top);
  const colW = W / ps.length;
  const maxSol = Math.max(...ps.map((p) => p.sol));
  const wy = y(price);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      role="img"
      aria-label={`Collateral pools against SOL at ${usd(price)}: ` + ps.map((p) => `${shortName(p)} ${compact(p.sol)} SOL, ${poolState(p, price) === "held" ? "held" : poolState(p, price) === "soft" ? "in margin call" : "a lender may sell"}`).join("; ")}
    >
      <defs>
        <pattern id="lm-h" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke={CY} strokeOpacity=".6" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect x="0" y={wy} width={W} height={floor - wy} fill={CY} fillOpacity=".05" />
      {ps.map((p, i) => {
        const w = Math.max(10, (colW - 34) * (p.sol / maxSol));
        const cx = colW * i + colW / 2;
        const x = cx - w / 2;
        const yt = y(p.legs[0].triggerPriceUsd), yb = Math.max(yt + 10, y(p.legs[p.legs.length - 1].triggerPriceUsd));
        const st = poolState(p, price);
        const dy = st === "hard" ? floor - yb : 0;
        const ty = floor + 24;
        return (
          <g key={p.group}>
            {st !== "hard" ? <line x1={cx} x2={cx} y1={0} y2={yt} stroke={INK} strokeOpacity=".16" /> : null}
            <rect
              x={x}
              y={yt + dy}
              width={w}
              height={yb - yt}
              rx={Math.min(6, w / 3)}
              fill={st === "hard" ? CY : st === "soft" ? "url(#lm-h)" : "#171512"}
              stroke={st === "held" ? INK : CY}
              strokeDasharray={p.inferred ? "1.5 2.5" : undefined}
            />
            <text x={cx} y={ty} fill={INK} fontSize="12.5" textAnchor="middle">
              {shortName(p)}
            </text>
            <text x={cx} y={ty + 16} fill={MUTED} fontSize="11.5" textAnchor="middle">
              {compact(p.sol)} SOL · from {usd(p.legs[0].triggerPriceUsd)}
            </text>
            <text x={cx} y={ty + 31} fill={MUTED} fontSize="11.5" textAnchor="middle">
              {(names[p.companyId] ?? "").replace(" Industries", "")}
              {p.inferred ? " · inferred" : ""}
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
