import Link from "next/link";

// Money: one place for selling. Sales and Store & pricing are pages of the
// app; HQ in 3D is a full-screen page of its own, so it's a plain link.

export function MoneyTabs({ current }: { current: "sales" | "sell" }) {
  return (
    <nav className="seg" aria-label="Money" style={{ marginBottom: 16 }}>
      <Link href="/sales" aria-current={current === "sales" ? "page" : undefined}>
        Sales
      </Link>
      <Link href="/sell" aria-current={current === "sell" ? "page" : undefined}>
        Store &amp; pricing
      </Link>
      <a href="/hq">HQ in 3D</a>
    </nav>
  );
}
