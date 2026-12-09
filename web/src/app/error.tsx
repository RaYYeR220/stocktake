"use client";

import Link from "next/link";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <header className="phead" style={{ paddingBottom: 40 }}>
          <h1>This page could not be built.</h1>
          <p className="lede">
            The Stocktake API returned something the page could not read, and no saved snapshot covers it. Nothing on this page is shown rather than show a wrong number.
            {error.digest ? ` Reference ${error.digest}.` : ""}
          </p>
          <div className="ctas" style={{ justifyContent: "flex-start" }}>
            <button className="btn pri" type="button" onClick={() => reset()}>
              Try again
            </button>
            <Link className="btn sec" href="/">
              Back to the start
            </Link>
          </div>
        </header>
      </div>
    </main>
  );
}
