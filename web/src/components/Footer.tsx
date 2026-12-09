import Link from "next/link";
import { API_URL } from "@/lib/api";
import { CG_API_URL } from "@/lib/format";

export default function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div>
          <p>Stocktake checks what Solana treasury companies report against what the chain shows.</p>
          <p style={{ marginTop: 6 }}>Chain data read from Solana mainnet. Company figures from filings and the CoinGecko public treasury API.</p>
          <div className="flinks" style={{ marginTop: 16 }}>
            <Link href="/methodology">Methodology</Link>
            <Link href="/corrections">Corrections</Link>
            <a href={`${API_URL}/v1/events.rss`}>Events RSS</a>
            <a href={`${API_URL}/v1/health`}>API status</a>
          </div>
        </div>
        <a className="cgmark" href={CG_API_URL} target="_blank" rel="noopener noreferrer">
          <img src="/coingecko-logo-white.png" width={100} height={28} alt="CoinGecko" />
          <span>Data by CoinGecko API</span>
        </a>
      </div>
    </footer>
  );
}
