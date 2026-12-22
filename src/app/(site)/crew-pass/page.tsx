import type { Metadata } from "next";
import { CREW_PERKS, CrewPassCard, SectionHead } from "@/components/sections";
import RestoreForm from "./RestoreForm";
import { crewConfigured } from "@/lib/server/crew";
import { CREW_PASS, SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: `${CREW_PASS.name}: no ads, live ${SITE.guideName}, longer hunts`,
  description: `Back ${SITE.name} with one ${CREW_PASS.price} payment: no ads, ${CREW_PASS.liveChats} live voice chats with ${SITE.guideName}, longer hunts and extra map looks. Every pin stays free.`,
  alternates: { canonical: "/crew-pass" },
};

const NOTICES: Record<string, { text: string; error?: boolean }> = {
  "restore=ok": { text: `${CREW_PASS.name} unlocked on this device. Welcome back.` },
  "restore=expired": { text: "That link has expired. Ask for a fresh one below.", error: true },
  "restore=devices": { text: "This pass is already on its maximum number of devices.", error: true },
  "restore=failed": { text: "That didn't work just now. Try the link again in a minute.", error: true },
  "restore=busy": { text: "Too many tries in a row. Give it a few minutes.", error: true },
  "checkout=closed": { text: `${CREW_PASS.name} isn't on sale yet.`, error: true },
  "checkout=busy": { text: "Too many tries in a row. Give it a few minutes.", error: true },
  "checkout=failed": { text: "The checkout page didn't open. You haven't been charged. Please try again.", error: true },
};

export default async function CrewPassPage({ searchParams }: { searchParams: Promise<{ restore?: string; checkout?: string }> }) {
  const { restore, checkout } = await searchParams;
  const notice = NOTICES[`restore=${restore}`] ?? NOTICES[`checkout=${checkout}`];
  return (
    <div className="page page--wide">
      {notice && <p className={`voice-notice ${notice.error ? "voice-notice--error" : ""}`}>{notice.text}</p>}
      <div className="section--split" style={{ display: "grid", padding: 0 }}>
        <div>
          <SectionHead
            page
            eyebrow={CREW_PASS.name}
            title={
              <>
                Join the <span className="grad-text">crew</span>
              </>
            }
            lede="The map, every code and every guide are free, and they stay free. This is for people who want the extras and like the idea of an independent guide sticking around."
          />
          <div className="prose">
            <h2>What you get</h2>
            <ul>
              {CREW_PERKS.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <h2>What&apos;s a live chat?</h2>
            <p>
              The everyday {SITE.guideName} answers from the map in your browser: instant, free and unlimited. In a live chat you
              talk to a full conversational voice AI that also steers the map. It costs us money every minute, which is why it&apos;s
              capped, even here.
            </p>
            {crewConfigured() && (
              <>
                <h2 id="restore">On a new device?</h2>
                <p>
                  Open the private link you got when you bought the pass. Lost it? Enter the email you paid with and we&apos;ll send a
                  new one.
                </p>
                <RestoreForm />
              </>
            )}
          </div>
        </div>
        <CrewPassCard compact />
      </div>
    </div>
  );
}
