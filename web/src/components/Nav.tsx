"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "./Brand";

const LINKS = [
  { href: "/#companies", label: "Companies", match: "" },
  { href: "/ladder", label: "Ladder", match: "/ladder" },
  { href: "/corrections", label: "Corrections", match: "/corrections" },
  { href: "/methodology", label: "Methodology", match: "/methodology", cls: "hide-m" },
];

export default function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      <Link className="brand" href="/" aria-label="Stocktake home">
        <BrandMark />
        Stocktake
      </Link>
      <div className="links">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={l.cls} aria-current={l.match && path.startsWith(l.match) ? "page" : undefined}>
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
