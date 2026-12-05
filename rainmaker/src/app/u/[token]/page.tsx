import type { Metadata } from "next";
import { messageByToken } from "@/lib/mail/store";
import { maskEmail } from "@/lib/mail/tracking";
import { readDb } from "@/lib/store";

// The page an email's "Unsubscribe" link opens. It asks for one tap rather
// than unsubscribing on load: some workplace email scanners open every link.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

const wrap: React.CSSProperties = { minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "var(--bg, #fdfcfc)" };
const card: React.CSSProperties = { maxWidth: 420, width: "100%", textAlign: "center", display: "grid", gap: 14, padding: "28px 22px" };

export default async function UnsubscribePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const [{ token }, { done }] = await Promise.all([params, searchParams]);
  const [m, db] = await Promise.all([messageByToken(token).catch(() => undefined), readDb()]);
  const from = db.profile.agencyName || db.profile.ownerName || "this sender";
  const who = m ? maskEmail(m.toEmail) : "";

  return (
    <main style={wrap}>
      <div className="card" style={card}>
        {!m || done === "0" ? (
          <>
            <h1 style={{ fontSize: 22, margin: 0 }}>This link doesn&apos;t work any more</h1>
            <p className="muted" style={{ margin: 0 }}>Reply to the email with the word &quot;unsubscribe&quot; and you&apos;ll be removed.</p>
          </>
        ) : done === "1" || m.unsubscribedAt ? (
          <>
            <h1 style={{ fontSize: 22, margin: 0 }}>You&apos;re unsubscribed</h1>
            <p className="muted" style={{ margin: 0 }}>
              {who} won&apos;t get emails from {from} again.
            </p>
          </>
        ) : (
          <form method="post" action={`/api/m/u/${encodeURIComponent(token)}`} style={{ display: "grid", gap: 14 }}>
            <h1 style={{ fontSize: 22, margin: 0 }}>Unsubscribe?</h1>
            <p className="muted" style={{ margin: 0 }}>
              Stop emails from {from} to {who}.
            </p>
            <button className="btn primary lg" type="submit" name="confirm" value="1">
              Unsubscribe
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
