"use client";

import Link from "next/link";
import { useRef } from "react";
import type { ReplayModel } from "@/lib/replay";
import Freshness from "../Freshness";
import OutAndBack from "./OutAndBack";

export default function Hero({
  model,
  api,
  health,
  origin,
}: {
  model: ReplayModel;
  api: string;
  health: { lastChainSnapshot: string | null; lastCgPull: string | null };
  origin: { live: boolean; readAt: string };
}) {
  const chassis = useRef<HTMLDivElement>(null);
  return (
    <header className="hero" id="top">
      <OutAndBack model={model} variant="hero" chassisRef={chassis} idPrefix="hero" />
      <div className="chassis" ref={chassis}>
        <h1 className="enter">
          Reported once <br className="mb" />
          a quarter.
          <br />
          Moving every day.
        </h1>
        <p className="sub enter d1">
          {model.story.sentences.join(" ")} {model.story.filingLine}
        </p>
        <p className="sub-m enter d1">
          {model.story.chain}. {model.story.filingLine}
        </p>
        <div className="ctas enter d2">
          <Link className="btn pri" href={`/c/${model.companyId}#moves`}>
            See every {model.symbol} move
          </Link>
          <Link className="btn sec" href="/methodology">
            How it&rsquo;s checked
          </Link>
        </div>
      </div>
      <div className="proofbar">
        <Freshness api={api} lastChainSnapshot={health.lastChainSnapshot} lastCgPull={health.lastCgPull} live={origin.live} readAt={origin.readAt} pageChainAt={model.now.at} />
        <span className="hint">
          Replay of real moves from the API · click the object or press <kbd>←</kbd> <kbd>→</kbd> to step
        </span>
      </div>
    </header>
  );
}
