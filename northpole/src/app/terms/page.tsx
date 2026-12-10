import type { Metadata } from "next";
import { Footer, TopBar } from "@/components/chrome.tsx";

export const metadata: Metadata = { title: "Terms" };

/* DRAFT: have this reviewed by a lawyer before taking payments. */
export default function TermsPage() {
  const business = process.env.NEXT_PUBLIC_BUSINESS_NAME || "North Pole Calling";
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "the email address on our website";
  return (
    <div className="page">
      <TopBar />
      <main className="prose">
        <h1>Terms</h1>
        <p>These terms cover your use of {business}. By booking a call you agree to them.</p>

        <h2>The service</h2>
        <ul>
          <li>
            Santa on {business} is an <strong>AI-generated voice</strong>, not a real person. Calls are interactive stories for entertainment.
          </li>
          <li>Each call lasts up to about five minutes. A call counts once it connects.</li>
          <li>Your call pass works in the browser where you bought it for 45 days. To use it on another device, copy your pass link from the call screen.</li>
          <li>
            If a call drops in the first 90 seconds, that call is given back once per pass. If something else goes wrong, write to {email} and
            we&apos;ll offer another call or a refund.
          </li>
        </ul>

        <h2>Your part</h2>
        <ul>
          <li>You must be 18 or older and the parent or legal guardian of the child on the call.</li>
          <li>Please stay nearby while your child is on a call. You can end it at any time.</li>
          <li>Don&apos;t put sensitive or identifying details in Santa&apos;s notebook.</li>
          <li>Don&apos;t try to make Santa say harmful things, copy the service, or resell calls.</li>
        </ul>

        <h2>What Santa won&apos;t do</h2>
        <p>
          Santa never promises gifts, and nothing he says is a commitment by us or by you. He isn&apos;t a source of medical, legal or safety advice. AI
          can make mistakes; we design and test Santa carefully, but we can&apos;t guarantee every reply will be perfect.
        </p>

        <h2>Payments and refunds</h2>
        <p>
          Prices are in Canadian dollars and include any taxes shown at checkout. Payments are handled by Stripe. Unused calls can be refunded within
          30 days of purchase: just write to {email}.
        </p>

        <h2>Liability</h2>
        <p>
          To the extent the law allows, our total liability for any claim is limited to the amount you paid for the call pass. Nothing here limits
          rights you have under consumer protection law, including in Quebec.
        </p>

        <h2>Changes</h2>
        <p>We may update these terms. The version on this page when you book is the one that applies to that booking.</p>
        <p style={{ fontSize: "0.8rem" }}>Last updated: December 2026.</p>
      </main>
      <Footer />
    </div>
  );
}
