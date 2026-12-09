// The out-and-back object: an LST pool drawn as grains (1 grain = `unit` tokens) beside its
// withdraw authority (the gate). Grains leave and come back through the gate on the real dates,
// in the real amounts, from the API's supply history. Canvas 2D, DPR-aware, no library.

import { fmt, signed } from "@/lib/format";
import type { ReplayModel } from "@/lib/replay";

export interface Placement {
  orient: "h" | "v";
  cx: number;
  cy: number;
  /** Radius of the disc at its largest. */
  R: number;
  /** Distance from the pool centre to the gate. */
  gd?: number;
  /** How far the lane drops (or drifts) toward the exit edge, as a share of its length. */
  drop?: number;
  grain?: number;
  /** Offset of the inferred-account marks, in flow coordinates. */
  inf?: [number, number];
}

export interface EngineOptions {
  model: ReplayModel;
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  place: (W: number, H: number) => Placement;
  labelPos?: (G: Placement & { ed: number; gd: number }, d: { R: number; ro: number; marks: number[] }) => Record<string, [number, number, number, number]>;
  onState?: (s: EngineState) => void;
  onLayout?: (G: Placement & { ed: number; gd: number }) => void;
  still?: boolean;
  startPaused?: boolean;
}

export interface EngineState {
  moment: number;
  supply: number;
  statement: string;
  playing: boolean;
  burst: string;
}

const GOLD = Math.PI * (3 - Math.sqrt(5));
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const eIO = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const wrap = (a: number) => {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
};

const INTRO = 1.05;
const REPACK = 1.4;
const FADE = 0.45;
const S = 38; // samples per transit path

interface Seg {
  m: number; // moment index
  t0: number;
  t1: number;
  dir?: number;
  burstIds?: number[];
  burstLabel?: string;
  from?: number;
  to?: number;
}

interface Transit {
  g: number;
  dir: 1 | -1; // 1 = out of the pool, -1 = into the pool
  t0: number;
  dur: number;
  off: number; // offset into path arrays
  gateF: number; // fraction of the path at the gate
  cross: number; // time it crosses the gate
  seg: number;
}

/** Seeded rng so the composition is the same on every load. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mountOutAndBack(o: EngineOptions) {
  const { model, root, canvas } = o;
  const ctx = canvas.getContext("2d")!;
  const still = !!o.still;
  const unit = model.unit;
  const moments = model.moments;
  const count = (supply: number) => Math.max(0, Math.round(supply / unit));

  // ---- simulate the pool: who is in it, when grains leave and arrive ------------------------
  const N0 = count(moments[0].supply);
  const cohort: number[] = [];
  const rank: number[] = [];
  const enterT: number[] = [];
  const exitT: number[] = [];
  for (let i = 0; i < N0; i++) {
    cohort.push(0);
    rank.push(i);
    enterT.push(-Infinity);
    exitT.push(Infinity);
  }
  let members: number[] = [...Array(N0).keys()];
  let nextCohort = 1;
  // versions of the packing: at time t, grain g sits at spiral index idx with a cohort gap flag
  const homes: Array<Array<[number, number, number]>> = Array.from({ length: N0 }, (_, i) => [[-Infinity, i, 0]]);
  const transits: Transit[] = [];
  const segs: Seg[] = [];
  const pendingOrder: Array<{ ids: number[]; t0: number; win: number; fly: number; dir: number }> = [];

  const pack = (t: number) => {
    // newer cohorts sit in a ring outside the base cohort: the oldest one that still holds a real share
    const byCohort = new Map<number, number>();
    members.forEach((g) => byCohort.set(cohort[g], (byCohort.get(cohort[g]) ?? 0) + 1));
    const base = [...byCohort.entries()].sort((a, b) => a[0] - b[0]).find(([, n]) => n >= members.length * 0.03)?.[0] ?? 0;
    members.sort((a, b) => cohort[a] - cohort[b] || rank[a] - rank[b]);
    members.forEach((g, idx) => {
      const h = homes[g];
      const gap = cohort[g] > base ? 1 : 0;
      const last = h[h.length - 1];
      if (!last || last[1] !== idx || last[2] !== gap) h.push([t, idx, gap]);
    });
  };

  let t = 1.1; // the start state holds briefly
  segs.push({ m: 0, t0: 0, t1: t });
  for (let mi = 1; mi < moments.length; mi++) {
    const m = moments[mi];
    if (m.kind === "move") {
      const t0 = t;
      const want = count(m.from ?? 0);
      // small drift between moves (supply that changed below the alert threshold)
      if (members.length > want) leave(members.length - want, t0, 0.25, 0.95, -1);
      else if (members.length < want) arrive(want - members.length, t0, 0.25, 1.1, -1);
      const n = count(m.to ?? 0) - count(m.from ?? 0);
      const win = clamp(0.35 + Math.abs(n) / 1800, 0.35, 1.45);
      const fly = n < 0 ? 1.45 : 1.85;
      const segIndex = segs.length;
      const ids = n < 0 ? leave(-n, t0 + 0.3, win, fly, segIndex) : n > 0 ? arrive(n, t0 + 0.3, win, fly, segIndex) : [];
      const end = t0 + 0.3 + win + fly;
      if (n < 0) pack(t0 + 0.3 + win * 0.7 + fly * 0.4);
      t = end + 0.75;
      segs.push({ m: mi, t0, t1: t, dir: Math.sign(n), burstIds: ids, burstLabel: `${signed((m.to ?? 0) - (m.from ?? 0))} ${model.symbol}`, from: m.from, to: m.to });
    } else if (m.kind === "now") {
      segs.push({ m: mi, t0: t, t1: t + 4.6 });
      t += 4.6;
    } else {
      const dur = m.kind === "statement" ? 1.9 : 1.6;
      segs.push({ m: mi, t0: t, t1: t + dur });
      t += dur;
    }
  }
  const T_END = t;
  const T_NOW = segs[segs.length - 1].t0;

  function leave(k: number, t0: number, win: number, fly: number, seg: number): number[] {
    // the longest-held grains leave first; within a cohort, the rim goes before the core
    const cand = [...members].sort((a, b) => cohort[a] - cohort[b] || rank[b] - rank[a]).slice(0, k);
    const set = new Set(cand);
    members = members.filter((g) => !set.has(g));
    cand.forEach((g) => {
      exitT[g] = t0; // placeholder; ordered below by angle once homes are known
    });
    const ids = cand;
    ids.forEach((g) => transits.push({ g, dir: 1, t0, dur: fly, off: 0, gateF: 0, cross: 0, seg }));
    pendingOrder.push({ ids, t0, win, fly, dir: 1 });
    return ids;
  }
  function arrive(k: number, t0: number, win: number, fly: number, seg: number): number[] {
    const c = nextCohort++;
    const ids: number[] = [];
    for (let j = 0; j < k; j++) {
      const g = cohort.length;
      cohort.push(c);
      rank.push(j);
      enterT.push(t0);
      exitT.push(Infinity);
      homes.push([]);
      members.push(g);
      ids.push(g);
      transits.push({ g, dir: -1, t0, dur: fly, off: 0, gateF: 0, cross: 0, seg });
    }
    pack(t0);
    pendingOrder.push({ ids, t0, win, fly, dir: -1 });
    return ids;
  }
  const N = cohort.length;
  // per-grain noise for the intro and lane spread
  const rnd = rng(7);
  const lat = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N), ndl = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    lat[i] = (rnd() + rnd() + rnd()) / 1.5 - 1;
    nx[i] = rnd();
    ny[i] = rnd();
    ndl[i] = rnd() * 0.18;
  }

  // home in normalised units at time t: [u, v] with radius sqrt(idx + .5) (+ cohort gap)
  const GAP = 2.2; // in units of sqrt(index); converted to pixels with the density
  const homeAt = (g: number, idx: number, gap: number): [number, number] => {
    const r = Math.sqrt(idx + 0.5) + gap * GAP;
    const a = wrap(idx * GOLD + (cohort[g] ? 0.9 * cohort[g] : 0));
    return [r * Math.cos(a), r * Math.sin(a)];
  };
  // largest normalised radius over the replay, to scale the disc to R
  let maxR = 1;
  for (let g = 0; g < N; g++) for (const [, idx, gap] of homes[g]) maxR = Math.max(maxR, Math.sqrt(idx + 0.5) + gap * GAP);

  // order departures and arrivals by angle to the gate (the side facing the gate goes first)
  const trKey = new Map<string, Transit>();
  for (const tr of transits) trKey.set(`${tr.g}:${tr.dir}:${tr.t0}`, tr);
  for (const p of pendingOrder) {
    const angle = (g: number) => {
      const h = homes[g].filter((x) => x[0] <= p.t0 || p.dir < 0);
      const [, idx, gap] = (p.dir < 0 ? homes[g][homes[g].length - 1] : h[h.length - 1]) ?? [0, 0, 0];
      const [u, v] = homeAt(g, idx, gap);
      return Math.abs(Math.atan2(v, u)) - 0.35 * (Math.hypot(u, v) / maxR);
    };
    const ids = [...p.ids].sort((a, b) => angle(a) - angle(b));
    ids.forEach((g, r) => {
      const at = p.t0 + p.win * (ids.length > 1 ? r / (ids.length - 1) : 0);
      const tr = trKey.get(`${g}:${p.dir}:${p.t0}`)!;
      tr.t0 = at;
      const [, idx, gap] = homes[g][homes[g].length - 1] ?? [0, 0, 0];
      const [u, v] = homeAt(g, idx, gap);
      tr.dur = p.fly * (0.72 + 0.45 * Math.abs(Math.atan2(v, u)) / Math.PI);
      if (p.dir > 0) exitT[g] = at;
      else enterT[g] = at;
    });
  }
  const transitOf = new Map<number, { out?: Transit; in?: Transit }>();
  for (const tr of transits) {
    const e = transitOf.get(tr.g) ?? {};
    if (tr.dir > 0) e.out = tr;
    else e.in = tr;
    transitOf.set(tr.g, e);
  }

  // marks for inferred accounts (dotted outlines), area-true at the pool's density
  const marks = moments
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.mark)
    .map(({ m, i }) => ({ i, sol: m.mark!.sol, t0: segs.find((s) => s.m === i)!.t0 }));
  const statementSegs = segs.filter((s) => moments[s.m].kind === "statement");
  const ringMoment = model.ring?.afterMomentId ? moments.findIndex((m) => m.id === model.ring!.afterMomentId) : -1;
  const ringSeg = ringMoment >= 0 ? segs.find((s) => s.m === ringMoment) : null;
  const ringShowT = ringSeg ? ringSeg.t1 - 0.6 : segs[segs.length - 1].t0;

  // ---- layout -----------------------------------------------------------------------------
  let W = 1, H = 1, dpr = 1;
  let G: Placement & { ed: number; gd: number; drop: number } = { orient: "h", cx: 0, cy: 0, R: 1, ed: 1, gd: 1, drop: 0.1 };
  let px = 1; // pixels per normalised unit
  let path = new Float32Array(0), cum = new Float32Array(0);
  const markPos: Array<[number, number, number]> = [];
  const labs: Record<string, HTMLElement | null> = {};
  ["gate", "lane", "pool", "ring", "burst"].forEach((k) => (labs[k] = root.querySelector(`[data-lab="${k}"]`)));
  const markLabs = Array.from(root.querySelectorAll<HTMLElement>("[data-lab-mark]"));

  const toS = (u: number, v: number): [number, number] => (G.orient === "h" ? [G.cx + u, G.cy + v] : [G.cx - v, G.cy + u]);

  function homePx(g: number, tt: number): [number, number] {
    const h = homes[g];
    let k = h.length - 1;
    while (k > 0 && h[k][0] > tt) k--;
    const cur = homeAt(g, h[k][1], h[k][2]);
    if (k > 0 && tt - h[k][0] < REPACK && h[k][0] > -Infinity) {
      const prev = homeAt(g, h[k - 1][1], h[k - 1][2]);
      const q = eIO(clamp((tt - h[k][0]) / REPACK));
      return [(prev[0] + (cur[0] - prev[0]) * q) * px, (prev[1] + (cur[1] - prev[1]) * q) * px];
    }
    return [cur[0] * px, cur[1] * px];
  }
  /** Outer radius of the pool at time t, in pixels. */
  function rimAt(tt: number): number {
    let r = 0;
    for (let g = 0; g < N; g++) {
      if (enterT[g] > tt || exitT[g] <= tt) continue;
      const h = homes[g];
      let k = h.length - 1;
      while (k > 0 && h[k][0] > tt) k--;
      r = Math.max(r, Math.sqrt(h[k][1] + 0.5) + h[k][2] * GAP);
    }
    return r * px;
  }

  function build() {
    const r = root.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    const p = o.place(W, H);
    const ed = p.orient === "h" ? W - p.cx : H - p.cy;
    const gd = p.gd ?? p.R + Math.min(170, Math.max(110, ed * 0.28));
    G = { drop: 0.1, ...p, ed, gd };
    root.dataset.orient = G.orient;
    px = G.R / maxR;
    // transit paths
    const rimMemo = new Map<number, number>();
    path = new Float32Array(transits.length * S * 2);
    cum = new Float32Array(transits.length * S);
    const gap = 5, X = G.ed + 30, drop = G.drop * (G.ed - G.gd);
    transits.forEach((tr, ti) => {
      const o2 = ti * S * 2;
      let p2 = 0;
      const put = (u: number, v: number) => {
        path[o2 + p2 * 2] = u;
        path[o2 + p2 * 2 + 1] = v;
        p2++;
      };
      const bez = (a: number[], b: number[], c: number[], d: number[], n: number, skip: boolean) => {
        for (let s = skip ? 1 : 0; s <= n; s++) {
          const q = s / n, m = 1 - q;
          put(m * m * m * a[0] + 3 * m * m * q * b[0] + 3 * m * q * q * c[0] + q * q * q * d[0], m * m * m * a[1] + 3 * m * m * q * b[1] + 3 * m * q * q * c[1] + q * q * q * d[1]);
        }
      };
      const g = tr.g, lo = lat[g];
      const Gp = [G.gd, lo * gap * 0.8];
      const Xp = [X, drop + lo * (24 + 0.035 * (G.ed - G.gd))];
      const lc1 = [G.gd + (X - G.gd) * 0.38, lo * gap];
      const lc2 = [X - (X - G.gd) * 0.3, drop * 0.85 + lo * (14 + 0.02 * (G.ed - G.gd))];
      const [hu, hv] = homePx(g, tr.dir > 0 ? tr.t0 : tr.t0 + tr.dur + 5);
      const a0 = Math.atan2(hv, hu), r0 = Math.hypot(hu, hv);
      const rk = tr.seg >= 0 ? segs[tr.seg].t0 : Math.round(tr.t0 * 20) / 20;
      if (!rimMemo.has(rk)) rimMemo.set(rk, rimAt(rk));
      const Re = rimMemo.get(rk)! + 6;
      if (tr.dir > 0) {
        const te = Math.sign(a0 || 1) * 0.07;
        for (let s = 0; s <= 18; s++) {
          const q = s / 18, a = a0 + (te - a0) * eIO(q), rr = r0 + (Re - r0) * clamp(q * 2.4);
          put(rr * Math.cos(a), rr * Math.sin(a));
        }
        const E = [path[o2 + (p2 - 1) * 2], path[o2 + (p2 - 1) * 2 + 1]];
        bez(E, [E[0] + 34, E[1] * 0.5], [G.gd - 46, Gp[1]], Gp, 6, true);
        tr.gateF = p2 - 1;
        bez(Gp, lc1, lc2, Xp, 13, true);
      } else {
        const rl = Math.max(r0 * 1.2, r0 + 8);
        bez(Xp, lc2, lc1, Gp, 13, false);
        tr.gateF = p2 - 1;
        const te = Math.sign(a0 || 1) * 0.07, Ein = [rl * Math.cos(te), rl * Math.sin(te)];
        bez(Gp, [G.gd - 46, Gp[1]], [Ein[0] + 40, Ein[1] * 0.5], Ein, 6, true);
        for (let s = 1; s <= 18; s++) {
          const q = s / 18, a = te + (a0 - te) * eIO(q), rr = rl + (r0 - rl) * eIO(clamp((q - 0.4) / 0.6));
          put(rr * Math.cos(a), rr * Math.sin(a));
        }
      }
      while (p2 < S) {
        path[o2 + p2 * 2] = path[o2 + (p2 - 1) * 2];
        path[o2 + p2 * 2 + 1] = path[o2 + (p2 - 1) * 2 + 1];
        p2++;
      }
      const c = ti * S;
      cum[c] = 0;
      for (let s = 1; s < S; s++) cum[c + s] = cum[c + s - 1] + Math.hypot(path[o2 + s * 2] - path[o2 + s * 2 - 2], path[o2 + s * 2 + 1] - path[o2 + s * 2 - 1]);
      tr.gateF = cum[c + tr.gateF] / (cum[c + S - 1] || 1);
      tr.off = ti;
      tr.cross = tr.t0 + tr.dur * (tr.dir > 0 ? Math.sqrt(tr.gateF) : 1 - Math.sqrt(1 - tr.gateF));
    });
    // marks
    markPos.length = 0;
    const Rmax = G.R;
    let off = 0;
    marks.forEach((mk) => {
      const r = px * Math.sqrt(mk.sol / model.rate / unit);
      const base = p.inf ?? (G.orient === "h" ? [-(Rmax + 44 + r), Rmax * 0.08] : [Rmax * 0.1, Rmax + 16 + r]);
      markPos.push([base[0] - (G.orient === "h" ? off : 0), base[1] + (G.orient === "v" ? off : 0), r]);
      off += r * 2 + 18;
    });
    placeLabels();
    o.onLayout?.(G);
    computeCross();
  }

  let pu = 0, pv = 0;
  function at(ti: number, f: number) {
    const c = ti * S, o2 = ti * S * 2, L = cum[c + S - 1] * f;
    let lo = 0, hi = S - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cum[c + m] <= L) lo = m;
      else hi = m;
    }
    const seg = cum[c + hi] - cum[c + lo], k = seg > 0 ? (L - cum[c + lo]) / seg : 0;
    pu = path[o2 + lo * 2] + (path[o2 + hi * 2] - path[o2 + lo * 2]) * k;
    pv = path[o2 + lo * 2 + 1] + (path[o2 + hi * 2 + 1] - path[o2 + lo * 2 + 1]) * k;
  }
  let fprog = 0, settle = 1;
  /** 0 hidden · 1 rest · 2 transit */
  function grain(g: number, tt: number): number {
    const tro = transitOf.get(g);
    if (tro?.in && tt < tro.in.t0) return 0;
    if (tro?.in && tt < tro.in.t0 + tro.in.dur) {
      const tau = (tt - tro.in.t0) / tro.in.dur;
      fprog = 1 - (1 - tau) * (1 - tau);
      at(tro.in.off, fprog);
      return 2;
    }
    if (tro?.out && tt >= tro.out.t0) {
      const tau = (tt - tro.out.t0) / tro.out.dur;
      if (tau >= 1) return 0;
      fprog = tau * tau;
      at(tro.out.off, fprog);
      return 2;
    }
    const [u, v] = homePx(g, tt);
    const br = tt > 1.1 ? 1 + 0.007 * Math.sin(tt * 2 * Math.PI / 4.8) : 1;
    pu = u * br;
    pv = v * br;
    settle = tro?.in ? clamp((tt - tro.in.t0 - tro.in.dur) / 1.4) : 1;
    return 1;
  }

  // ---- labels -------------------------------------------------------------------------------
  function setLab(el: HTMLElement | null | undefined, u: number, v: number, ax: number, ay: number) {
    if (!el) return;
    const [x, y] = toS(u, v);
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(${ax}%,${ay}%)`;
  }
  let ringR = 0;
  function placeLabels() {
    const R = G.R, h = G.orient === "h";
    ringR = rimAt(T_NOW);
    if (h) {
      setLab(labs.gate, G.gd, -30, -50, -100);
      setLab(labs.lane, G.ed - 28, G.drop * (G.ed - G.gd) * 0.9 - (24 + 0.035 * (G.ed - G.gd)) - 10, -100, -100);
      setLab(labs.pool, -R * 0.74 - 6, -R * 0.74 - 4, -100, -100);
      setLab(labs.ring, ringR * 0.72 + 10, ringR * 0.72 + 4, 0, 0);
      markLabs.forEach((el, i) => markPos[i] && setLab(el, markPos[i][0], markPos[i][1] + markPos[i][2] + 10, -50, 0));
    } else {
      setLab(labs.gate, G.gd, -26, 0, -50);
      setLab(labs.lane, G.ed - 16, -14, 0, -100);
      setLab(labs.pool, -R - 10, 0, -50, -100);
      setLab(labs.ring, ringR + 10, -R * 0.2, -50, 0);
      markLabs.forEach((el, i) => markPos[i] && setLab(el, markPos[i][0] + markPos[i][2] + 8, markPos[i][1], -50, 0));
    }
    if (o.labelPos) {
      const lp = o.labelPos(G, { R, ro: ringR, marks: markPos.map((m) => m[2]) });
      for (const k in lp) {
        const [u, v, ax, ay] = lp[k];
        if (k.startsWith("mark")) setLab(markLabs[+k.slice(4)], u, v, ax, ay);
        else setLab(labs[k], u, v, ax, ay);
      }
    }
  }

  // ---- clock --------------------------------------------------------------------------------
  let tt = still ? T_NOW + 1.6 : 0;
  let intro = still ? 1 : 0, alpha = 1, fadeIn = 1, paused = !!o.startPaused, raf = 0, last = 0, visible = true;
  let gateOpen = 0, gateTarget = 0;
  const STEPS = segs.map((s, i) => (i === 0 ? 0.6 : s.m === segs[segs.length - 1].m ? s.t0 + 1.6 : s.t1 - 0.05));

  // gate-crossing times per segment, for the readout ticker
  const crossBySeg = new Map<number, number[]>();
  function computeCross() {
    crossBySeg.clear();
    for (const tr of transits) {
      if (!crossBySeg.has(tr.seg)) crossBySeg.set(tr.seg, []);
      crossBySeg.get(tr.seg)!.push(tr.cross);
    }
    crossBySeg.forEach((a) => a.sort((x, y) => x - y));
  }
  const fracPassed = (seg: number, t1: number) => {
    const a = crossBySeg.get(seg);
    if (!a || !a.length) return 1;
    let lo = 0, hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m] <= t1) lo = m + 1;
      else hi = m;
    }
    return lo / a.length;
  };

  let lastState = "";
  function report() {
    let si = 0;
    for (let i = 0; i < segs.length; i++) if (segs[i].t0 <= tt + 1e-6) si = i;
    const seg = segs[si];
    const m = moments[seg.m];
    let supply = m.supply;
    if (m.kind === "move") supply = (seg.from ?? 0) + ((seg.to ?? 0) - (seg.from ?? 0)) * fracPassed(si, tt);
    let statement = "";
    for (const s of statementSegs) {
      if (s.t0 <= tt) {
        const txt = moments[s.m].statement ?? "";
        statement = txt.slice(0, Math.floor(txt.length * clamp((tt - s.t0 - 0.1) / 1.3)));
      }
    }
    const st: EngineState = { moment: seg.m, supply, statement, playing: !paused && !still, burst: "" };
    const key = `${st.moment}|${Math.round(supply)}|${statement.length}|${st.playing}`;
    if (key !== lastState) {
      lastState = key;
      o.onState?.(st);
    }
    root.classList.toggle("st-ring", !!model.ring && tt >= ringShowT);
    marks.forEach((mk, i) => markLabs[i]?.classList.toggle("on", tt >= mk.t0 + 0.3));
  }

  // ---- draw ---------------------------------------------------------------------------------
  const INK = "239,235,227", CY = "111,211,242";
  const restAlpha = model.lstConfidence === "published" ? 0.95 : 0.74;
  const settleCols = [0, 1, 2, 3, 4].map((b) => {
    const q = b / 4;
    return `rgba(${Math.round(111 + 128 * q)},${Math.round(211 + 24 * q)},${Math.round(242 - 15 * q)},${(0.95 - (0.95 - restAlpha) * q).toFixed(2)})`;
  });
  const settleB: number[][] = [[], [], [], [], []];
  const rest: number[] = [], noise: number[] = [], cyanSq: number[] = [];
  let curRim = 0;
  function draw() {
    const h = G.orient === "h";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = alpha * fadeIn;
    // lane: rim → gate → exit edge
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(${INK},0.13)`;
    ctx.beginPath();
    let [x, y] = toS(curRim + 8, 0);
    ctx.moveTo(x, y);
    [x, y] = toS(G.gd - 10, 0);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.beginPath();
    const X = G.ed + 30, drop = G.drop * (G.ed - G.gd);
    const p1 = toS(G.gd + (X - G.gd) * 0.38, 0), p2 = toS(X - (X - G.gd) * 0.3, drop * 0.85), p3 = toS(X, drop);
    [x, y] = toS(G.gd + 10, 0);
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
    ctx.stroke();
    // gate: two short hairlines across the lane; it lights up while grains pass
    const ga = gateOpen, gp = 6 + 4 * ga, len = 17;
    ctx.strokeStyle =
      ga > 0.02
        ? `rgba(${Math.round(239 - 128 * ga)},${Math.round(235 - 24 * ga)},${Math.round(227 + 15 * ga)},${(0.62 + 0.38 * ga).toFixed(2)})`
        : `rgba(${INK},0.62)`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    [x, y] = toS(G.gd, -gp);
    ctx.moveTo(x, y);
    [x, y] = toS(G.gd, -gp - len);
    ctx.lineTo(x, y);
    [x, y] = toS(G.gd, gp);
    ctx.moveTo(x, y);
    [x, y] = toS(G.gd, gp + len);
    ctx.lineTo(x, y);
    ctx.stroke();
    // inferred accounts: dotted outlines, never merged with the pool
    marks.forEach((mk, i) => {
      const ip = clamp((tt - mk.t0) / 0.9);
      if (ip <= 0 || !markPos[i]) return;
      ctx.save();
      ctx.setLineDash([1.4, 3.6]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(${INK},${(0.62 * Math.min(1, ip * 1.6)).toFixed(2)})`;
      const [ix, iy] = toS(markPos[i][0], markPos[i][1]);
      ctx.beginPath();
      ctx.arc(ix, iy, markPos[i][2], -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * easeOut(ip));
      ctx.stroke();
      ctx.restore();
    });
    // grains
    rest.length = 0;
    noise.length = 0;
    cyanSq.length = 0;
    for (let b = 0; b < 5; b++) settleB[b].length = 0;
    ctx.beginPath();
    let streaks = 0, near = 0, rimMax = 0;
    let headU = -1e9, headG = -1, inHead = -1, inHeadG = -1;
    const introE = intro < 1;
    for (let g = 0; g < N; g++) {
      const st = grain(g, tt);
      if (st === 0) continue;
      let u = pu, v = pv;
      if (introE && st === 1 && enterT[g] === -Infinity) {
        const q = easeOut(clamp((intro - ndl[g]) / 0.82));
        const nu = (nx[g] - 0.5) * W * 0.9, nv = (ny[g] - 0.5) * H * 0.7;
        u = nu + (u - nu) * q;
        v = nv + (v - nv) * q;
        if (q < 0.985) {
          const [sx, sy] = toS(u, v);
          noise.push(sx, sy);
          continue;
        }
      }
      if (st === 1) {
        const [sx, sy] = toS(u, v);
        if (settle < 1) settleB[Math.min(4, Math.floor(settle * 4.999))].push(sx, sy);
        else rest.push(sx, sy);
        const rr = Math.hypot(u, v);
        if (rr > rimMax) rimMax = rr;
        continue;
      }
      // in transit: a short streak along the velocity
      const f0 = fprog, u1 = u, v1 = v;
      const tro = transitOf.get(g)!;
      const tr = tt >= (tro.out?.t0 ?? Infinity) ? tro.out! : tro.in!;
      grain(g, tt - 0.018);
      let du = u1 - pu, dv = v1 - pv;
      const sp = Math.hypot(du, dv);
      const L = Math.min(7, sp * 0.62);
      const [sx, sy] = toS(u1, v1);
      if (Math.abs(f0 - tr.gateF) < 0.06) near++;
      if (tr.dir > 0) {
        if (u1 > headU && u1 < G.ed - 10) {
          headU = u1;
          headG = g;
        }
      } else if (f0 > inHead && f0 < tr.gateF + 0.2) {
        inHead = f0;
        inHeadG = g;
      }
      if (L < 1.7) {
        cyanSq.push(sx, sy);
        continue;
      }
      du /= sp;
      dv /= sp;
      const [tx, ty] = toS(u1 - du * L, v1 - dv * L);
      ctx.moveTo(tx, ty);
      ctx.lineTo(sx, sy);
      streaks++;
    }
    ctx.lineWidth = 1.15;
    ctx.lineCap = "butt";
    ctx.strokeStyle = `rgba(${CY},0.92)`;
    if (streaks) ctx.stroke();
    const sz = G.grain ?? 2, hs = sz / 2;
    ctx.fillStyle = `rgba(${INK},${restAlpha})`;
    ctx.beginPath();
    for (let j = 0; j < rest.length; j += 2) ctx.rect(rest[j] - hs, rest[j + 1] - hs, sz, sz);
    ctx.fill();
    if (noise.length) {
      ctx.fillStyle = `rgba(${INK},0.45)`;
      ctx.beginPath();
      for (let j = 0; j < noise.length; j += 2) ctx.rect(noise[j] - 0.75, noise[j + 1] - 0.75, 1.5, 1.5);
      ctx.fill();
    }
    for (let b = 0; b < 5; b++) {
      const a = settleB[b];
      if (!a.length) continue;
      ctx.fillStyle = settleCols[b];
      ctx.beginPath();
      for (let j = 0; j < a.length; j += 2) ctx.rect(a[j] - hs, a[j + 1] - hs, sz, sz);
      ctx.fill();
    }
    if (cyanSq.length) {
      ctx.fillStyle = `rgba(${CY},0.92)`;
      ctx.beginPath();
      for (let j = 0; j < cyanSq.length; j += 2) ctx.rect(cyanSq[j] - hs, cyanSq[j + 1] - hs, sz, sz);
      ctx.fill();
    }
    gateTarget = near > 0 ? 1 : 0;
    curRim = rimMax || curRim;
    // the amount rides the stream
    const lb = labs.burst;
    if (lb) {
      let txt = "", u = 0, v = 0, show = false;
      let si = 0;
      for (let i = 0; i < segs.length; i++) if (segs[i].t0 <= tt) si = i;
      const seg = segs[si];
      if (seg.dir && seg.dir < 0 && headG >= 0) {
        grain(headG, tt);
        u = Math.min(pu, G.ed - (h ? 300 : 60));
        v = h ? G.drop * (u - G.gd) * 0.8 : -26;
        txt = seg.burstLabel ?? "";
        show = u > G.gd + 20;
      } else if (seg.dir && seg.dir > 0 && inHeadG >= 0) {
        grain(inHeadG, tt);
        u = Math.min(Math.max(pu, G.gd + 60), G.ed - (h ? 300 : 60));
        v = h ? G.drop * (u - G.gd) * 0.8 : -26;
        txt = seg.burstLabel ?? "";
        show = true;
      }
      if (show) {
        const L = Math.max(1, G.ed - G.gd), q = clamp((u - G.gd) / L);
        if (lb.textContent !== txt) lb.textContent = txt;
        setLab(lb, u, h ? v + 10 + (24 + 0.035 * L) * q + 6 : v, h ? -50 : 0, h ? 0 : -50);
      }
      lb.style.opacity = show ? "1" : "0";
    }
  }

  // ---- loop ---------------------------------------------------------------------------------
  function frame(now: number) {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    if (!paused) {
      if (intro < 1) intro = Math.min(1, intro + dt / INTRO);
      else if (tt < T_END) tt += dt;
      else {
        alpha = Math.max(0, alpha - dt / FADE);
        if (alpha === 0) {
          tt = 0;
          alpha = 1;
          fadeIn = 0;
        }
      }
      if (fadeIn < 1) fadeIn = Math.min(1, fadeIn + dt / 0.5);
    }
    gateOpen += (gateTarget - gateOpen) * Math.min(1, dt * 9);
    draw();
    report();
    if (visible && !still && !paused) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && visible && !still && !paused) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }
  function renderOnce() {
    draw();
    gateOpen = gateTarget;
    draw();
    report();
  }

  const api = {
    steps: STEPS,
    segs: segs.map((s) => ({ m: s.m, t0: s.t0 })),
    replay() {
      tt = 0;
      alpha = 1;
      fadeIn = 0;
      intro = 1;
      paused = false;
      if (still) renderOnce();
      else kick();
      report();
    },
    play() {
      if (still) return;
      if (tt >= T_END) tt = 0;
      paused = false;
      lastState = "";
      kick();
      report();
    },
    pause() {
      paused = true;
      lastState = "";
      report();
    },
    toggle() {
      if (paused) api.play();
      else api.pause();
    },
    /** Jumps to the settled state after moment `m` and pauses. */
    goto(m: number) {
      const i = segs.findIndex((s) => s.m === m);
      if (i < 0) return;
      tt = STEPS[i];
      intro = 1;
      alpha = 1;
      fadeIn = 1;
      paused = true;
      lastState = "";
      renderOnce();
    },
    step(d: number) {
      let i = 0;
      for (let k = 0; k < segs.length; k++) if (segs[k].t0 <= tt + 1e-6) i = k;
      let j = d > 0 ? (tt < STEPS[i] - 0.02 ? i : i + 1) : tt > STEPS[i] + 0.02 ? i : i - 1;
      j = clamp(j, 0, segs.length - 1);
      api.goto(segs[j].m);
    },
    isPaused: () => paused || still,
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    },
  };

  // ---- lifecycle ----------------------------------------------------------------------------
  build();
  let rz = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(rz);
    rz = requestAnimationFrame(() => {
      build();
      if (still || paused) renderOnce();
    });
  });
  ro.observe(root);
  const io =
    "IntersectionObserver" in window && !still
      ? new IntersectionObserver((es) => {
          visible = es[0].isIntersecting;
          if (visible) kick();
        })
      : null;
  io?.observe(root);
  const onVis = () => {
    visible = !document.hidden;
    if (visible) kick();
  };
  document.addEventListener("visibilitychange", onVis);
  if (still || paused) {
    intro = 1;
    renderOnce();
  } else kick();
  if (document.fonts?.ready)
    document.fonts.ready.then(() => {
      build();
      if (still || paused) renderOnce();
    });
  return api;
}

export type OutAndBackApi = ReturnType<typeof mountOutAndBack>;
export { fmt };
