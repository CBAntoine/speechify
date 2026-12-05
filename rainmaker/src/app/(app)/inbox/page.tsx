import type { Metadata } from "next";
import { Inbox } from "@/components/inbox/Inbox";
import { PageHead } from "@/components/ui";
import { AGENTS } from "@/lib/agents/roster";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage() {
  const db = await readDb();
  return (
    <div className="page">
      <PageHead title="Inbox" sub="What your agents wrote, waiting for your OK: read it, edit it, send it. Replies from people are in Email." />
      <Inbox
        drafts={db.drafts}
        tasks={db.tasks}
        agents={AGENTS.map((a) => ({ id: a.id, name: a.name, icon: a.icon, color: a.color }))}
        gmail={Boolean(db.mail?.account && !db.mail.account.error)}
        leads={db.leads.map((l) => ({ id: l.id, name: l.name }))}
      />
    </div>
  );
}
