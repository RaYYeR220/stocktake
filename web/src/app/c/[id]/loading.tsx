export default function Loading() {
  return (
    <main id="main" className="page" aria-busy="true">
      <div className="col">
        <header className="chead">
          <p className="crumbs">Companies</p>
          <h1 style={{ color: "var(--muted)" }}>Reading the chain…</h1>
          <p className="lede">Loading the company&rsquo;s filings, CoinGecko entry and accounts from the Stocktake API.</p>
        </header>
      </div>
    </main>
  );
}
