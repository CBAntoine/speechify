import { route } from "@/lib/http";
import { K } from "@/lib/mail/store";
import type { MailThread } from "@/lib/mail/types";
import { listRecs } from "@/lib/records";

// Conversations: people who wrote back, newest first.

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const status = q.get("status");
  const leadId = q.get("leadId");
  const words = (q.get("q") ?? "").trim().toLowerCase();
  const match: Record<string, string> = {};
  if (status === "new" || status === "handled") match.status = status;
  if (leadId) match.leadId = leadId;
  const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 40));
  let list = await listRecs<MailThread>(K.thread, { match: Object.keys(match).length ? match : undefined, before: q.get("before") || undefined, limit: words ? 1000 : limit });
  if (words) list = list.filter((t) => t.email.includes(words) || t.name?.toLowerCase().includes(words) || t.subject.toLowerCase().includes(words)).slice(0, limit);
  const threads = list.map(({ messages, ...t }) => {
    const last = messages[messages.length - 1];
    return { ...t, count: messages.length, preview: last?.text.slice(0, 200) ?? "", lastDirection: last?.direction };
  });
  return Response.json({ threads, next: list.length === limit ? list[list.length - 1].lastAt : null });
});
