"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmt, short } from "@/lib/format";
import type { ReplayModel } from "@/lib/replay";
import { mountOutAndBack, type EngineState, type OutAndBackApi, type Placement } from "./engine";

type Variant = "hero" | "figure";

const CONF_WORD: Record<string, string> = {
  published: "published",
  branded: "company-branded",
  third_party: "third-party label",
  inferred: "inferred",
};

function placement(variant: Variant, getTop: () => number) {
  return (W: number, H: number): Placement => {
    if (variant === "figure") {
      if (W < 560) {
        const R = Math.min(72, W * 0.2);
        return { orient: "v", cx: W * 0.6, cy: R + 46, R, gd: R + 64, drop: 0.08, grain: 1.4 };
      }
      const R = Math.min(96, H * 0.25);
      return { orient: "h", cx: W * 0.42, cy: H * 0.5, R, gd: R + 120, drop: 0.12, grain: 1.5 };
    }
    if (W <= 760) {
      // portrait: the pool on top, the gate below it, the lane runs down the screen
      const R = Math.min(78, W * 0.2);
      return { orient: "v", cx: W * 0.62, cy: R + 26, R, gd: R + 62, drop: 0.05, grain: 1.6, inf: [R + 40, R * 1.05] };
    }
    const top = getTop();
    // the object sits in the flow under the chassis (reduced motion): centre it in its own box
    if (top <= 0) {
      const R = Math.min(150, (H - 70) / 2);
      return { orient: "h", cx: W / 2, cy: H / 2, R, drop: 0.1 };
    }
    // room under the disc: readout (ro1 + two lines + statement), scrubber, proof bar
    const R = Math.max(92, Math.min(160, (H - top - 30 - 22 - 152 - 46) / 2));
    return { orient: "h", cx: W / 2, cy: top + 30 + R, R, drop: 0.1 };
  };
}

export default function OutAndBack({
  model,
  variant = "hero",
  chassisRef,
  idPrefix = "ob",
}: {
  model: ReplayModel;
  variant?: Variant;
  chassisRef?: React.RefObject<HTMLElement | null>;
  idPrefix?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<OutAndBackApi | null>(null);
  const [st, setSt] = useState<EngineState>({ moment: model.moments.length - 1, supply: model.now.supply, statement: "", playing: false, burst: "" });
  const [reduced, setReduced] = useState(false);
  const [ready, setReady] = useState(false);
  const marks = useMemo(() => model.moments.filter((m) => m.mark), [model]);

  useEffect(() => {
    const root = rootRef.current, canvas = canvasRef.current;
    if (!root || !canvas) return;
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReduced(rm);
    const getTop = () => {
      const c = chassisRef?.current;
      if (!c) return root.getBoundingClientRect().height * 0.5;
      return c.getBoundingClientRect().bottom - root.getBoundingClientRect().top;
    };
    const api = mountOutAndBack({
      model,
      root,
      canvas,
      still: rm,
      place: placement(variant, getTop),
      onState: setSt,
      labelPos: (G, dd): Record<string, [number, number, number, number]> => {
        if (variant === "figure" && G.orient === "h") return { pool: [0, -G.R - 12, -50, -100], lane: [G.ed - 16, (G.drop ?? 0.1) * (G.ed - G.gd) + 34, -100, 0] };
        if (G.orient === "v") {
          const inf = G.inf ?? [0, 0];
          return {
            pool: [0, G.R + 14, -100, -50],
            gate: [G.gd, -24, 0, -50],
            lane: [G.ed - 12, 14, -100, -100],
            ring: [G.R + 8, -G.R * 0.3, 0, 0],
            ...(dd.marks[0] != null ? { mark0: [inf[0] + dd.marks[0] + 8, inf[1], -50, 0] as [number, number, number, number] } : {}),
          };
        }
        return {};
      },
      onLayout: (G) => {
        const ro = readoutRef.current;
        if (!ro) return;
        if (variant === "hero" && G.orient === "h") ro.style.top = Math.round(G.cy + G.R + 22) + "px";
        else ro.style.top = "";
      },
    });
    apiRef.current = api;
    setReady(true);
    return () => api.destroy();
  }, [model, variant, chassisRef]);

  // keep the current moment visible in the scrubber without scrolling the page
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const cur = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !cur) return;
    const l = cur.offsetLeft - list.offsetLeft, r = l + cur.offsetWidth;
    if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth) list.scrollTo({ left: l - list.clientWidth / 2 + cur.offsetWidth / 2, behavior: reduced ? "auto" : "smooth" });
  }, [st.moment, reduced]);

  const m = model.moments[st.moment] ?? model.moments[model.moments.length - 1];
  const isNow = m.kind === "now";
  const supplyText = `${model.symbol} ${fmt(st.supply)}` + (isNow ? ` = ${fmt(model.now.sol)} SOL` : "");
  const ringMoment = model.ring?.afterMomentId ? model.moments.findIndex((x) => x.id === model.ring!.afterMomentId) : -1;

  const onKey = (e: React.KeyboardEvent) => {
    const api = apiRef.current;
    if (!api) return;
    if (e.key === "ArrowRight") api.step(1);
    else if (e.key === "ArrowLeft") api.step(-1);
    else if (e.key === " ") api.toggle();
    else if (e.key === "Enter") api.replay();
    else if (e.key === "Home") api.goto(0);
    else if (e.key === "End") api.goto(model.moments.length - 1);
    else return;
    e.preventDefault();
  };

  const poolNote = `${CONF_WORD[model.lstConfidence]}${model.openPool ? " · open to outside holders" : ""} · 1 grain = ${fmt(model.unit)} ${model.symbol}`;
  const seqId = `${idPrefix}-seq`;

  const obj = (
      <div
        ref={rootRef}
        className={`obj obj-${variant}`}
        tabIndex={0}
        role="img"
        aria-roledescription="replay"
        aria-label={model.liveSentence + " Use the left and right arrow keys to step through the moves, space to pause."}
        aria-describedby={seqId}
        onKeyDown={onKey}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a,button")) return;
          apiRef.current?.replay();
        }}
      >
        <canvas ref={canvasRef} aria-hidden="true" />
        <span className="lab lab-gate" data-lab="gate" aria-hidden="true">
          <span className="k">withdraw authority</span>
          <b>{short(model.gate.address)}</b>
          <span className="k">{model.gate.confidenceLabel}</span>
        </span>
        <span className="lab lab-lane" data-lab="lane" aria-hidden="true">
          to accounts the company has not published
        </span>
        <span className="lab lab-pool" data-lab="pool" aria-hidden="true">
          <b>{model.symbol} stake pool</b>
          <span className="k">{poolNote}</span>
        </span>
        {marks.map((mk, i) => (
          <span className="lab lab-mark" data-lab-mark={i} key={mk.id} aria-hidden="true">
            <b>{mk.mark!.title}</b>
            <span className="k">{mk.mark!.note}</span>
            <span className="k">inferred · upper bound only</span>
          </span>
        ))}
        {model.ring ? (
          <span className="lab lab-ring" data-lab="ring" aria-hidden="true">
            <b>
              {short(model.ring.address)} · {fmt(model.ring.sol)} SOL
            </b>
            <span className="k">
              {model.ring.status}
              {model.ring.epoch != null ? ` · epoch ${model.ring.epoch}` : ""}
            </span>
          </span>
        ) : null}
        <span className="lab lab-burst" data-lab="burst" aria-hidden="true" />
      </div>
  );

  return (
    <>
      {variant === "figure" ? <div className="objc">{obj}</div> : obj}

      <div ref={readoutRef} className={`readout readout-${variant}${ready ? " is-ready" : ""}`}>
        <p className="ro1">
          <span>{m.when}</span>
          <i aria-hidden="true">·</i>
          <span>{supplyText}</span>
          <i aria-hidden="true">·</i>
          <span>{m.filing}</span>
          {m.confidence && m.kind !== "statement" ? <span className="lvl">{CONF_WORD[m.confidence]}</span> : null}
        </p>
        <p className="ro2">
          <span>{m.sentence}</span>
          {m.link ? (
            <>
              {" "}
              <a href={m.link.href} target="_blank" rel="noopener noreferrer">
                {m.link.label}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </>
          ) : null}
        </p>
        <p className={`ro3${st.statement ? " on" : ""}`}>
          <span className="stmt-k">Company statement</span>
          <span className="stmt">{st.statement}</span>
        </p>
        <div className="scrub">
          <div className="ctl" role="group" aria-label="Replay controls">
            <button type="button" onClick={() => apiRef.current?.step(-1)} aria-label="Previous moment">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M6.5 1.5 3 5l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>
            <button type="button" onClick={() => apiRef.current?.toggle()} aria-pressed={!st.playing} disabled={reduced}>
              {st.playing ? "Pause" : "Play"}
            </button>
            <button type="button" onClick={() => apiRef.current?.step(1)} aria-label="Next moment">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M3.5 1.5 7 5 3.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>
          </div>
          <ol className="moments" ref={listRef} aria-label="Real moments in this replay">
            {model.moments.map((x, i) => (
              <li key={x.id}>
                <button
                  type="button"
                  className={`mom mom-${x.kind}${i <= st.moment ? " past" : ""}`}
                  aria-current={i === st.moment ? "step" : undefined}
                  onClick={() => apiRef.current?.goto(i)}
                >
                  <span className="d">{x.chipDate}</span>
                  <span className="v">{x.chip}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <ol id={seqId} className={reduced ? "seq" : "seq sr-only"} aria-label="The moves, in order">
        {model.moments.map((x, i) => (
          <li key={x.id}>
            <span className="d">{x.when}</span>
            <span className="s">
              {x.kind === "move" || x.kind === "start" || x.kind === "now" ? `${model.symbol} ${fmt(x.supply)}. ` : ""}
              {x.kind === "statement" ? "Company statement: " : ""}
              {x.sentence}
              {i === ringMoment && model.ring ? ` Stake account ${short(model.ring.address)} holds ${fmt(model.ring.sol)} SOL, ${model.ring.status}.` : ""}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
