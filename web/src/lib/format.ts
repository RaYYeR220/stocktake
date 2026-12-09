// Number and date formatting shared by server and client code. All dates are shown in UTC.

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Whole units with thousands separators: 1,911,420. */
export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** Short form used in headlines: 3.67M, 925k. */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return Math.round(n / 1e3) + "k";
  return fmt(n);
}

export const signed = (n: number) => (n < 0 ? "−" : "+") + fmt(Math.abs(n));
export const signedCompact = (n: number) => (n < 0 ? "−" : "+") + compact(Math.abs(n));

export const pct = (x: number, d = 1) => (x * 100).toFixed(d) + "%";
export const usd = (n: number, d = 2) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const usdWhole = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

export const short = (a: string) => (a.length > 12 ? a.slice(0, 4) + "…" + a.slice(-4) : a);

const pad = (n: number) => String(n).padStart(2, "0");

/** "Dec 4, 22:37 UTC" */
export function utc(iso: string): string {
  const d = new Date(iso);
  return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** "Dec 4" (adds the year when it is not the reference year). */
export function day(isoOrYmd: string, refYear?: number): string {
  const [y, m, d] = isoOrYmd.slice(0, 10).split("-").map(Number);
  const yr = refYear ?? new Date().getUTCFullYear();
  return `${MON[m - 1]} ${d}` + (y !== yr ? ` ${y}` : "");
}

/** "Dec 4 2026" */
export const dayYear = (isoOrYmd: string) => {
  const [y, m, d] = isoOrYmd.slice(0, 10).split("-").map(Number);
  return `${MON[m - 1]} ${d} ${y}`;
};

/** "4 min ago", "6 h ago", "2 days ago" */
export function ago(iso: string | null | undefined, now: number): string {
  if (!iso) return "never";
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Removes the filing clause the API appends to event sentences; the site shows the deadline on its own. */
export const trimSentence = (s: string) => s.replace(/\s*Next mandatory filing \([^)]*\) due in \d+ days?\.\s*$/, "");

/** First word of a form name: "40-F (annual financial statements and MD&A)" -> "40-F". */
export const formShort = (f: string) => f.split(" (")[0];

export const solscanAccount = (a: string) => `https://solscan.io/account/${a}`;
export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;

export const CG_API_URL = "https://www.coingecko.com/en/api";
