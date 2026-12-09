import { CG_API_URL } from "@/lib/format";

/** The attribution CoinGecko asks for, next to every figure that comes from its API. */
export function DataByCg({ label = "Data by CoinGecko API" }: { label?: string }) {
  return (
    <a className="cg" href={CG_API_URL} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}
