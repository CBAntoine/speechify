import type { Metadata } from "next";
import { Footer, TopBar } from "@/components/chrome.tsx";

export const metadata: Metadata = { title: "Privacy" };

/*
 * DRAFT: written to match how this app actually works. Have it reviewed by a
 * lawyer for COPPA (US), PIPEDA and the OPC's children's privacy guidance
 * (Canada) and Quebec Law 25 before taking payments.
 */
export default function PrivacyPage() {
  const business = process.env.NEXT_PUBLIC_BUSINESS_NAME || "North Pole Calling";
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "the email address on our website";
  return (
    <div className="page">
      <TopBar />
      <main className="prose">
        <h1>Privacy</h1>
        <p>
          {business} makes personalised Santa story calls for children, booked and set up by a parent or guardian. We collect as little as we can,
          keep it for as short a time as we can, and never sell it. This page explains exactly what happens.
        </p>

        <h2>Who this is for</h2>
        <p>
          Our service is aimed at children, but only adults can use it: a parent or guardian (18 or older) books the call, fills in Santa&apos;s
          notebook and starts the call. Paying by card and ticking &quot;I am the parent or guardian&quot; is how you give consent for your child to
          take part.
        </p>

        <h2>What we collect, and why</h2>
        <ul>
          <li>
            <strong>Santa&apos;s notebook</strong> (your child&apos;s nickname, age range, a proud moment, a chosen adventure and any optional notes).
            It&apos;s stored only in your own browser, for up to 30 days, and you can delete it any time. When a call starts, it is sent to our voice
            provider so Santa can personalise that call. Please don&apos;t include last names, addresses, schools or other identifying details.
          </li>
          <li>
            <strong>The call itself.</strong> Your child&apos;s voice is turned into text in real time so Santa can reply. We do not keep any audio
            recordings. A text transcript and a short automatic summary are kept by our voice provider for up to 7 days so we can check that calls are
            safe and working, and are then deleted.
          </li>
          <li>
            <strong>Payment.</strong> Stripe handles your payment. We receive confirmation that you paid, which plan you bought and how many calls are
            used. We never see your full card number. Stripe keeps payment records as the law requires.
          </li>
          <li>
            <strong>A call-pass cookie</strong> in your browser that remembers how many calls you have left. It contains no personal information.
          </li>
          <li>
            <strong>Basic server logs</strong> (such as IP addresses) for security and to prevent abuse, kept for a short time.
          </li>
        </ul>
        <p>We do not use advertising cookies or trackers, we do not build profiles of children, and we never use calls to train AI models.</p>

        <h2>Who we share it with</h2>
        <ul>
          <li>
            <strong>ElevenLabs</strong> provides Santa&apos;s voice, speech recognition and the AI conversation, under a data processing agreement.
            Their servers may be outside Canada, including in the United States.
          </li>
          <li>
            <strong>Stripe</strong> processes payments.
          </li>
          <li>Our hosting provider runs the website.</li>
        </ul>
        <p>We don&apos;t share or sell information to anyone else, except if the law requires it.</p>

        <h2>Safety</h2>
        <p>
          Santa follows strict rules: he never asks for personal details, never promises gifts, and if a child says they are hurt or unsafe he gently
          tells them to talk to a grown-up who takes care of them. Automated checks review each reply before it&apos;s spoken. If a transcript shows a
          child may be at risk, we may contact the parent who booked the call.
        </p>

        <h2>Your choices</h2>
        <ul>
          <li>Delete the notebook on your device any time from the call screen (&quot;Forget it&quot;).</li>
          <li>Ask us to delete a call&apos;s transcript sooner, or ask what we hold, by writing to {email}.</li>
          <li>End any call at any moment with the red button.</li>
        </ul>

        <h2>Contact</h2>
        <p>
          Questions or requests: {email}. If you&apos;re not satisfied with our answer, you can contact the Office of the Privacy Commissioner of
          Canada (or the Commission d&apos;accès à l&apos;information in Quebec).
        </p>
        <p style={{ fontSize: "0.8rem" }}>Last updated: December 2026.</p>
      </main>
      <Footer />
    </div>
  );
}
