import Link from "next/link";
import { AreaSquare } from "@/components/marks";

export default function NotFound() {
  return (
    <main id="main" className="page">
      <div className="wrap">
        <header className="phead" style={{ paddingBottom: 40 }}>
          <AreaSquare size={64} reported={1} verified={0} upper={0} reportedOnly />
          <h1 style={{ marginTop: 28 }}>Nothing reported at this address.</h1>
          <p className="lede">
            This page does not exist. Companies are listed by their Stocktake id, such as <Link href="/c/forward">/c/forward</Link>.
          </p>
          <div className="ctas" style={{ justifyContent: "flex-start" }}>
            <Link className="btn pri" href="/#companies">
              See every company
            </Link>
            <Link className="btn sec" href="/">
              Back to the replay
            </Link>
          </div>
        </header>
      </div>
    </main>
  );
}
