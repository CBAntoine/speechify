import type { Metadata } from "next";
import Link from "next/link";
import { FEATURES, PUBLIC_CONFIG, SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy policy", alternates: { canonical: "/privacy" } };

/** Describes what this deployment does today: sections appear when the feature behind them is switched on. */
export default function Privacy() {
  const shops = [PUBLIC_CONFIG.amazonTag && "Amazon", PUBLIC_CONFIG.ebayCampaign && "eBay", PUBLIC_CONFIG.viatorPartner && "Viator"].filter((x) => !!x);
  return (
    <article className="page">
      <h1>Privacy policy</h1>
      <div className="prose" style={{ marginTop: 24 }}>
        <p>This is what {SITE.name} collects and why. There are no accounts, and we collect as little as we can.</p>
        <h2>Talking to {SITE.guideName}</h2>
        <p>
          When you tap the microphone, your browser turns your speech into text. Depending on the browser, that happens on your device
          or on the servers of its maker (Google for Chrome, Apple for Safari, Microsoft for Edge) under their privacy policy. The
          answer is worked out in your browser, so your question isn&apos;t sent to us. If you ask for a real street or place, or for
          a route, those words or map points are sent through our server to OpenStreetMap-based services to look them up.
        </p>
        <p>
          A <strong>live chat</strong> is different: your voice and the conversation are processed by ElevenLabs, a voice AI company,
          under its own policy. We have audio recording switched off, and the written transcript is deleted after 30 days. We
          don&apos;t use your voice to identify you. Please don&apos;t share personal information in a conversation.
        </p>
        <h2>What stays on your device</h2>
        <p>
          The secrets you&apos;ve ticked off, your map settings and whether answers are read aloud are saved in your browser&apos;s
          storage. We never receive them. A progress link you copy contains the list of what you&apos;ve found, so anyone you send it to can
          see that list. Clearing your browser data removes all of it.
        </p>
        <h2>Cookies</h2>
        <ul>
          <li>
            <strong>Essential:</strong> if you use the free live chat, a signed cookie remembers that for a week.
            {FEATURES.pass ? " If you buy a Crew Pass, another keeps it unlocked on your device." : ""}
          </li>
          {PUBLIC_CONFIG.adsenseClient && (
            <li>
              <strong>Advertising:</strong> Google AdSense may use cookies to show and measure ads. You can manage ad personalisation in
              your Google settings.
            </li>
          )}
          {shops.length > 0 && (
            <li>
              <strong>Shop links:</strong> {new Intl.ListFormat("en").format(shops)} may set a cookie when you follow a link there, so a
              purchase can be credited to us.
            </li>
          )}
        </ul>
        <h2>Visitor counts</h2>
        <p>
          We count page views with Vercel Web Analytics, which uses no cookies and doesn&apos;t follow you across other sites. Our host,
          Vercel, also handles technical data such as your IP address to deliver the site and stop abuse.
        </p>
        <h2>The map</h2>
        <p>Street detail loads from OpenFreeMap, which sees the IP address of the browser asking for it, as any website does.</p>
        {(FEATURES.newsletter || FEATURES.enquiries || FEATURES.pass) && (
          <>
            <h2>Email</h2>
            <p>
              {FEATURES.newsletter ? "If you join the daily brief, we keep your address with our email provider, Resend, until you unsubscribe with the link in any issue. " : ""}
              {FEATURES.enquiries ? "If you write to us, we use your details only to reply. " : ""}
              {FEATURES.pass ? "If you ask for your Crew Pass link again, Resend sends it to the address you paid with." : ""}
            </p>
          </>
        )}
        {FEATURES.pass && (
          <>
            <h2>Payments</h2>
            <p>
              Stripe handles Crew Pass payments. We never see your card number. Stripe keeps your email address, the purchase and how many
              live chats you&apos;ve used, which is how your pass works without an account.
            </p>
          </>
        )}
        {FEATURES.submissions && (
          <>
            <h2>Finds you send in</h2>
            <p>
              A find you submit, including the credit name and proof link if you add them, is stored in a public review list on GitHub and may
              be published on the site. Leave the name out if you&apos;d rather not be credited.
            </p>
          </>
        )}
        <h2>Your rights</h2>
        {FEATURES.enquiries ? (
          <p>
            You can ask to see or delete anything we hold that is linked to you. Use the form on the <Link href="/about#contact">About page</Link>.
          </p>
        ) : (
          <p>
            With no accounts, no mailing list and nothing on sale yet, we hold nothing that names you. When that changes, this page and a
            way to reach us change with it.
          </p>
        )}
        <p className="fine">Last changed on December 22, 2026.</p>
      </div>
    </article>
  );
}
