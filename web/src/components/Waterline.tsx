"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fmt, usd } from "@/lib/format";
import { KIND_WORD, lastCrossed, poolState, pools as toPools, totalsAt, type Pool } from "@/lib/ladder";
import type { LadderLeg } from "@/lib/types";

const RM = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

interface Geo {
  W: number;
  H: number;
  topY: number;
  botY: number;
  floorY: number;
  padX: number;
  narrow: boolean;
  slabs: Array<{ x: number; w: number; top: number; bottom: number }>;
  /** Narrow screens: one label block per pool, stacked to the right of the slabs. */
  tags: Array<{ x: number; y: number }>;
}

/**
 * The SOL price is the water. Each collateral pool hangs as a slab over its trigger zone (top = first
 * trigger, bottom = last). Water above a slab: held. Below a margin call: hatched, the company can
 * still cure. Below a liquidation or LTV cap: solid, it tips into the tray of SOL a lender may sell.
 * The waterline is the control: drag it, or use the arrow keys.
 */
export default function Waterline({ legs, live, names, liveAt }: { legs: LadderLeg[]; live: number; names: Record<string, string>; liveAt: string }) {
  const ps = useMemo(() => toPools(legs), [legs]);
  const trig = useMemo(() => [...new Set(legs.map((l) => l.triggerPriceUsd))].sort((a, b) => b - a), [legs]);
  const pmax = Math.max(80, Math.ceil((live * 1.2) / 10) * 10);
  const pmin = 20;
  const [price, setPrice] = useState(live);
  const [typed, setTyped] = useState(live.toFixed(2));
  const [withInferred, setWithInferred] = useState(true);
  const [geo, setGeo] = useState<Geo | null>(null);
  const band = useRef<HTMLDivElement>(null);
  const wl = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const lastInput = useRef(0);
  const reduced = useRef(false);

  // geometry from the band's size
  useLayoutEffect(() => {
    const el = band.current;
    if (!el) return;
    const layout = () => {
      const W = el.clientWidth, H = el.clientHeight;
      const narrow = W < 760;
      const padX = narrow ? 8 : 0;
      const floorY = H - 46, topY = narrow ? 78 : 64, botY = floorY - 22;
      const y = (p: number) => topY + ((pmax - p) / (pmax - pmin)) * (botY - topY);
      const chipZone = narrow ? 92 : 150;
      const sum = ps.reduce((s, p) => s + p.sol, 0);
      const slabs: Geo["slabs"] = [];
      if (!narrow) {
        const x0 = padX + chipZone, x1 = W - padX - 150, avail = x1 - x0, fill = 0.5;
        const k = (avail * fill) / sum, gap = ps.length > 1 ? (avail * (1 - fill)) / (ps.length - 1) : 0;
        let x = x0;
        for (const p of ps) {
          const w = Math.max(6, p.sol * k);
          const bottom = y(p.legs[p.legs.length - 1].triggerPriceUsd), top = Math.min(y(p.legs[0].triggerPriceUsd), bottom - 22);
          slabs.push({ x, w, top, bottom });
          x += w + gap;
        }
      } else {
        // narrow: thin slabs in up to two lanes, labels stacked in a column to their right
        const x0 = padX + chipZone, maxSol = Math.max(...ps.map((p) => p.sol));
        for (const p of ps) {
          const w = Math.round(14 + 48 * Math.sqrt(p.sol / maxSol));
          const bottom = y(p.legs[p.legs.length - 1].triggerPriceUsd), top = Math.min(y(p.legs[0].triggerPriceUsd), bottom - 22);
          let x = x0;
          for (const o of slabs) if (!(bottom + 6 < o.top || top > o.bottom + 6) && x < o.x + o.w + 8) x = o.x + o.w + 10;
          slabs.push({ x, w, top, bottom });
        }
      }
      const tags: Geo["tags"] = [];
      if (narrow) {
        const tx = Math.max(...slabs.map((s) => s.x + s.w)) + 14;
        let prev = -Infinity;
        slabs.forEach((s) => {
          const yy = Math.max(s.top - 6, prev + 8);
          tags.push({ x: tx, y: yy });
          prev = yy + 66;
        });
      }
      setGeo({ W, H, topY, botY, floorY, padX, narrow, slabs, tags });
    };
    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ps, pmax]);

  const yOf = useCallback((p: number) => (geo ? geo.topY + ((pmax - Math.min(pmax, Math.max(pmin, p))) / (pmax - pmin)) * (geo.botY - geo.topY) : 0), [geo, pmax]);
  const pOf = useCallback((yy: number) => (geo ? Math.max(pmin, Math.min(pmax, pmax - ((yy - geo.topY) / (geo.botY - geo.topY)) * (pmax - pmin))) : live), [geo, pmax, live]);

  const set = useCallback((p: number, fromUser = true) => {
    const v = Math.round(p * 100) / 100;
    setPrice(v);
    setTyped(v.toFixed(2));
    if (fromUser) lastInput.current = performance.now();
  }, []);

  // load: the water rises to the live price; then, while nobody touches it, it falls to $25 and back
  useEffect(() => {
    reduced.current = RM();
    if (reduced.current) return;
    let raf = 0, t0 = performance.now(), phase: "rise" | "idle" = "rise";
    let visible = true;
    const io = new IntersectionObserver((es) => (visible = es[0].isIntersecting));
    if (band.current) io.observe(band.current);
    const LOOP = 17000, START = 5000;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || drag.current) return;
      if (phase === "rise") {
        const u = Math.min(1, (now - t0) / 1100);
        set(pmin + (live - pmin) * (1 - Math.pow(1 - u, 3)), false);
        if (u >= 1) {
          phase = "idle";
          t0 = now;
        }
        return;
      }
      if (lastInput.current && now - lastInput.current < 20000) {
        t0 = now;
        return;
      }
      const t = (now - t0 - START) % LOOP;
      if (now - t0 < START) return;
      let p = live;
      if (t < 7600) p = live + (25 - live) * ease(t / 7600);
      else if (t < 8400) p = 25;
      else if (t < 11200) p = 25 + (live - 25) * ease((t - 8400) / 2800);
      set(p, false);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [live, set]);

  const tot = totalsAt(withInferred ? ps : ps.filter((p) => !p.inferred), price);
  const crossed = lastCrossed(withInferred ? ps : ps.filter((p) => !p.inferred), price);
  const valueText = `SOL at ${usd(price)}: ${fmt(tot.total)} SOL could become sellable, ${fmt(tot.hard)} of it a lender may sell and ${fmt(tot.soft)} in margin call${withInferred ? "" : ", inferred legs excluded"}.`;

  const onKey = (e: React.KeyboardEvent) => {
    let p = price;
    const step = e.shiftKey ? 5 : 1;
    switch (e.key) {
      case "ArrowUp":
      case "ArrowRight":
        p += step;
        break;
      case "ArrowDown":
      case "ArrowLeft":
        p -= step;
        break;
      case "PageUp": {
        const n = [...trig].reverse().find((t) => t > p + 0.001);
        p = n != null ? n + 0.01 : pmax;
        break;
      }
      case "PageDown": {
        const n = trig.find((t) => t < p - 0.001);
        p = n != null ? n : pmin;
        break;
      }
      case "Home":
        p = pmax;
        break;
      case "End":
        p = pmin;
        break;
      default:
        return;
    }
    e.preventDefault();
    set(Math.max(pmin, Math.min(pmax, p)));
  };

  const onDown = (e: React.PointerEvent) => {
    if (!band.current || (e.target as HTMLElement).closest("button,a,input")) return;
    drag.current = true;
    band.current.setPointerCapture(e.pointerId);
    const r = band.current.getBoundingClientRect();
    set(pOf(e.clientY - r.top));
    wl.current?.focus({ preventScroll: true });
    e.preventDefault();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !band.current) return;
    const r = band.current.getBoundingClientRect();
    set(pOf(e.clientY - r.top));
  };
  const onUp = () => {
    drag.current = false;
  };

  const wy = yOf(price);
  const label = (p: Pool) => {
    const co = names[p.companyId] ?? p.companyId;
    if (p.name.startsWith("Kamino obligation")) return { name: `${p.name.replace("Kamino obligation", "Kamino")} → ${co}`, sub: "link inferred" };
    return { name: `${p.name.replace(" (onchain lending protocol)", "")} → ${co}`, sub: "" };
  };

  return (
    <div>
      <div className="lhead">
        <div>
          <h1 className="enter">The price where treasuries become sellable.</h1>
          <p className="lede">
            Lenders&rsquo; triggers from company filings, Kamino liquidation prices from the chain, set against CoinGecko&rsquo;s SOL price. Drag the water, or type a price.
          </p>
        </div>
        <div className="tray-fig" aria-live="polite">
          <p className="k">
            SOL that could become sellable at <b>{usd(price)}</b>
          </p>
          <p className="n num">{fmt(tot.total)}</p>
          <p className="r">
            {tot.hard > 0 && tot.soft > 0
              ? `${fmt(tot.hard)} SOL past a hard trigger, where a lender may sell. ${fmt(tot.soft)} SOL in margin call, which the company can still cure.`
              : tot.hard > 0
                ? `All of it past a hard trigger, where a lender may sell.`
                : tot.soft > 0
                  ? `All of it in margin call, which the company can still cure. No hard trigger crossed yet.`
                  : `No trigger crossed at this price.`}
            <br />
            {crossed ? (
              <span className="m">
                Last trigger crossed: {KIND_WORD[crossed.leg.kind] ?? crossed.leg.kind} at {usd(crossed.leg.triggerPriceUsd)}, {label(crossed.pool).name}
                {crossed.pool.inferred ? " (inferred)" : ""}.
              </span>
            ) : (
              <span className="m">Above every disclosed trigger.</span>
            )}
          </p>
        </div>
      </div>

      <div className="ptools">
        <label className="pin">
          <span>SOL $</span>
          <input
            inputMode="decimal"
            aria-label="SOL price in US dollars"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0 && v <= 100000) {
                setPrice(Math.round(v * 100) / 100);
                lastInput.current = performance.now();
              }
            }}
          />
        </label>
        <button type="button" className="chip-btn" onClick={() => set(live)}>
          Back to live {usd(live)}
        </button>
        <button type="button" className="chip-btn" aria-pressed={withInferred} onClick={() => setWithInferred((x) => !x)}>
          Count inferred legs: {withInferred ? "yes" : "no"}
        </button>
        <span>
          Live price: CoinGecko /simple/price, read {liveAt}. Excluding inferred legs: <b className="num">{fmt(totalsAt(ps.filter((p) => !p.inferred), price).total)}</b>
        </span>
      </div>

      <div className="band" ref={band} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {geo ? (
          <>
            <svg className="scene" aria-hidden="true">
              <defs>
                <linearGradient id="thr" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="90">
                  <stop offset="0" stopColor="#efebe3" stopOpacity="0" />
                  <stop offset="1" stopColor="#efebe3" stopOpacity=".3" />
                </linearGradient>
              </defs>
              {ps.map((p, i) => {
                const s = geo.slabs[i];
                const st = poolState(p, price);
                if (st === "hard" || (!withInferred && p.inferred)) return null;
                const xs = s.w >= 60 ? [s.x + 10, s.x + s.w - 10] : [s.x + s.w / 2];
                return xs.map((x) => <line key={p.group + x} x1={x} x2={x} y1={0} y2={s.top} stroke="url(#thr)" className="thread" />);
              })}
              <path d={`M${geo.padX} ${geo.floorY - 7}V${geo.floorY + 0.5}H${geo.W - geo.padX}V${geo.floorY - 7}`} fill="none" stroke="#efebe3" strokeOpacity=".6" />
            </svg>
            <div className="water" style={{ transform: `translateY(${wy}px)`, height: Math.max(0, geo.floorY - wy) }} />
            {ps.map((p, i) => {
              const s = geo.slabs[i];
              const st = poolState(p, price);
              const off = !withInferred && p.inferred;
              const dy = geo.floorY - s.bottom - 0.5;
              const lb = label(p);
              const right = s.x + 300 > geo.W;
              return (
                <div
                  key={p.group}
                  className={`slab ${off ? "held" : st}${p.inferred ? " inferred" : ""}${p.assumed ? " assumed" : ""}`}
                  style={{
                    left: s.x,
                    top: s.top,
                    width: s.w,
                    height: s.bottom - s.top,
                    opacity: off ? 0.25 : 1,
                    transform: st === "hard" && !off ? `translateY(${dy}px)` : "none",
                    transition: reduced.current ? "none" : "transform .7s cubic-bezier(.34,1.3,.64,1), opacity .3s",
                  }}
                >
                  <div className="body" />
                  {p.legs.slice(1, -1).map((l) => (
                    <i key={l.label} className="notch" style={{ top: yOf(l.triggerPriceUsd) - s.top }} />
                  ))}
                  {geo.narrow ? null : <div className={`nm${right ? " r" : ""}`} style={st === "hard" && !off ? { bottom: "calc(100% + 6px)" } : undefined}>
                    {lb.name}
                    <span>
                      {fmt(p.sol)} SOL · {lb.sub || (p.inferred ? "inferred" : p.legs[0].confidence)}
                      {p.legs[0].basis === "live_onchain" ? " · live" : ""}
                      {p.assumed && !p.inferred ? " · rests on an assumption" : ""}
                    </span>
                  </div>}
                  {!geo.narrow && (st !== "hard" || off)
                    ? p.legs.map((l, j) => (
                        <div
                          key={l.label}
                          className={`tl${price <= l.triggerPriceUsd ? " on" : ""}${s.x + s.w + 150 > geo.W ? " l" : ""}`}
                          style={{ top: p.legs.length === 1 ? s.bottom - s.top : yOf(l.triggerPriceUsd) - s.top + (j === 0 && p.legs.length > 1 && s.bottom - s.top < 30 ? -6 : 0) }}
                        >
                          <b>{usd(l.triggerPriceUsd)}</b> {KIND_WORD[l.kind] ?? l.kind}
                        </div>
                      ))
                    : null}
                </div>
              );
            })}
            {geo.narrow
              ? ps.map((p, i) => {
                  const t = geo.tags[i], s = geo.slabs[i], lb = label(p), st = poolState(p, price);
                  const sy = st === "hard" ? geo.floorY - (s.bottom - s.top) / 2 : s.top + Math.min(10, (s.bottom - s.top) / 2);
                  return (
                    <div key={p.group + "t"}>
                      <svg className="scene" aria-hidden="true" style={{ pointerEvents: "none" }}>
                        <path d={`M${s.x + s.w + 2} ${sy}L${t.x - 4} ${t.y + 8}`} stroke="#efebe3" strokeOpacity=".3" fill="none" />
                      </svg>
                      <div className={`mtag ${st}`} style={{ left: t.x, top: t.y }}>
                        <b>{lb.name.replace(" Digital LLC", "").replace(" Industries", "").replace(" Bank", "")}</b>
                        <span>
                          {fmt(p.sol)} SOL · {lb.sub || (p.inferred ? "inferred" : p.legs[0].confidence)}
                        </span>
                        <span>
                          {p.legs.map((l, j) => (
                            <em key={l.label} className={price <= l.triggerPriceUsd ? "on" : ""}>
                              {j ? " · " : ""}
                              {usd(l.triggerPriceUsd)}
                            </em>
                          ))}{" "}
                          {st === "hard" ? "a lender may sell" : st === "soft" ? "margin call" : ""}
                        </span>
                      </div>
                    </div>
                  );
                })
              : null}
            <div
              ref={wl}
              className="wl"
              role="slider"
              tabIndex={0}
              aria-label="SOL price, the waterline. Arrow keys move it by 1 dollar, Shift by 5, Page Up and Page Down jump between triggers."
              aria-orientation="vertical"
              aria-valuemin={pmin}
              aria-valuemax={pmax}
              aria-valuenow={Math.round(price * 100) / 100}
              aria-valuetext={valueText}
              onKeyDown={onKey}
              style={{ transform: `translateY(${wy}px)` }}
            >
              <span className="line" />
              <span className="chip" style={{ left: geo.padX }}>
                SOL <b className="num">{usd(Math.min(pmax, Math.max(pmin, price)))}</b>
              </span>
              <span className="cap" style={{ left: geo.padX + 2 }}>
                {Math.abs(price - live) < 0.005 ? "live · CoinGecko" : price > pmax ? `${usd(price)} is above the band` : `live ${usd(live)} · drag`}
              </span>
            </div>
            <div className="tray-row" style={{ top: geo.floorY + 14, left: geo.padX, right: geo.padX }}>
              <span>
                SOL a lender may sell: <b className="num">{fmt(tot.hard)}</b>
              </span>
              <span>
                ${pmin} to ${pmax} shown · any price can be typed
              </span>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
