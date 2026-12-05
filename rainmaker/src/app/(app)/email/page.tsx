import type { Metadata } from "next";
import { headers } from "next/headers";
import { EmailCenter, type EmailTab } from "@/components/email/EmailCenter";
import { AGENTS } from "@/lib/agents/roster";
import { mailOverview } from "@/lib/mail/overview";
import { TEMPLATE_VARS } from "@/lib/mail/text";
import { siteUrlFrom } from "@/lib/site";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Email" };

const TABS: EmailTab[] = ["overview", "sent", "replies", "followups", "newsletters", "contacts", "templates", "settings"];

export default async function EmailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const [h, db] = await Promise.all([headers(), readDb()]);
  const overview = await mailOverview(siteUrlFrom(h));
  const asked = one("tab") as EmailTab | undefined;
  const tab = asked && TABS.includes(asked) ? asked : "overview";
  const leads = db.leads.filter((l) => !l.sample).map((l) => ({ id: l.id, name: l.name, email: l.email || undefined, stage: l.stage }));
  return (
    <div className="page">
      <EmailCenter
        initial={overview}
        tab={tab}
        gmail={one("gmail")}
        why={one("why")}
        leads={leads}
        agents={[...AGENTS.map((a) => ({ id: a.id, name: a.name }))]}
        blanks={TEMPLATE_VARS}
        ownerName={db.profile.ownerName}
      />
    </div>
  );
}
