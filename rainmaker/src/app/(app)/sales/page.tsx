import type { Metadata } from "next";
import { MoneyTabs } from "@/components/MoneyTabs";
import { Orders } from "@/components/sales/Orders";
import { PageHead } from "@/components/ui";
import { OFFERS } from "@/lib/catalog";
import { salesStats } from "@/lib/payments/encode";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sales" };

export default async function SalesPage() {
  const db = await readDb();
  return (
    <div className="page">
      <PageHead title="Money" sub="Every order, what it's worth each month, and where each new client's setup stands." />
      <MoneyTabs current="sales" />
      <Orders
        orders={db.orders}
        stats={salesStats(db.orders)}
        currency={db.store.currency}
        offers={OFFERS.map((o) => ({ id: o.id, name: o.name, kind: o.kind }))}
        leads={db.leads.filter((l) => !l.sample).map((l) => ({ id: l.id, name: l.name }))}
      />
    </div>
  );
}
