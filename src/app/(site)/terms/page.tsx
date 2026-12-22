import type { Metadata } from "next";
import { CREW_PASS, SITE, TALKING_MAPS } from "@/lib/site";

export const metadata: Metadata = { title: "Terms of use", alternates: { canonical: "/terms" } };

export default function Terms() {
  return (
    <article className="page">
      <h1>Terms of use</h1>
      <div className="prose" style={{ marginTop: 24 }}>
        <p>{SITE.disclaimer}</p>
        <h2>The guide</h2>
        <p>
          The content is here for entertainment and information. Game details change with patches, and labels like &quot;Reported&quot; and
          &quot;Theory&quot; mean exactly that. Answers from {SITE.guideName} can be wrong. The map is real-world Florida: don&apos;t use it
          to go looking for game secrets on private land.
        </p>
        <h2>Fair use of the site</h2>
        <p>
          Please don&apos;t overload the site or the voice guide, use automated tools to extract them, send in false finds or post anything
          unlawful. We may limit or end access for abuse.
        </p>
        <h2>{CREW_PASS.name}</h2>
        <p>
          The {CREW_PASS.name} is a single payment of {CREW_PASS.price} (plus tax where it applies). It isn&apos;t a subscription and never
          renews. It removes our ads, unlocks longer hunts and extra map looks for as long as this site runs, and includes{" "}
          {CREW_PASS.liveChats} live voice chats. Live chats depend on a service run by another company, so they can be unavailable at
          times.
        </p>
        <h2>{TALKING_MAPS.name}</h2>
        <p>
          The prices on the {TALKING_MAPS.name} page are a guide, not a contract. What gets built, when, and for how much is agreed in
          writing with each customer first.
        </p>
        <h2>Finds you send in</h2>
        <p>By sending in a find you let us publish it on the site, with credit if you give a name.</p>
        <h2>Links to other sites</h2>
        <p>
          We link to other sites and, where a page says so, may earn a commission on things you buy through a link. We&apos;re not
          responsible for what other sites publish.
        </p>
        <p className="fine">Last changed on December 22, 2026.</p>
      </div>
    </article>
  );
}
