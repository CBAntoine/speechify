import type { Metadata } from "next";
import "../biz.css";
import MapsHeader from "@/components/tour/MapsHeader";
import { FEATURES, TALKING_MAPS } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy", alternates: { canonical: "/talking-maps/privacy" } };

export default function MapsPrivacy() {
  return (
    <div className="biz">
      <MapsHeader />
      <article className="biz-prose">
        <h1>Privacy on our maps</h1>
        <p>This covers every map made with {TALKING_MAPS.name}, on its own page or inside another website. There are no accounts, no cookies and no ads.</p>
        <h2>When you ask a question</h2>
        <p>
          The answer is worked out in your own browser, so your question isn&apos;t sent to us. If you speak it, your browser turns the
          speech into text. Depending on the browser, that happens on your device or on its maker&apos;s servers (Google for Chrome, Apple for Safari,
          Microsoft for Edge) under their privacy policy.
        </p>
        <h2>Your location</h2>
        <p>
          The map only asks where you are when you ask what&apos;s near you or how to get somewhere, or when you turn on hands-free. It&apos;s used in
          your browser to find the closest places. To draw a route from where you&apos;re standing, that point is sent through our server to an
          OpenStreetMap-based route service. We don&apos;t store it.
        </p>
        <p>
          With hands-free on, your browser follows your location so the guide can speak when you reach a stop. We don&apos;t receive it. This
          ends when you turn hands-free off, reach the last stop or close the page. The browser tab also remembers which stop you were at,
          in case the page reloads, and forgets it when you close the tab.
        </p>
        <h2>Loading the map</h2>
        <p>
          Map images come from OpenFreeMap, which can tell which part of the map is on your screen. Our host is Vercel. Both see the IP
          address of the browser asking, as any website does. We count page views with Vercel Web Analytics, which uses no cookies.
        </p>
        <h2>Maps you make yourself</h2>
        <p>
          Your list is saved in your browser, and a preview link carries the whole map inside it, so we don&apos;t have a copy. (Samples we prepare for
          somebody are the exception: those are stored encrypted on this site, and only their link opens them.) Addresses you add are
          sent through our server to OpenStreetMap&apos;s search and route services to find them on the map.
        </p>
        {FEATURES.contact && (
          <>
            <h2>If you write to us</h2>
            <p>
              {FEATURES.enquiries ? "Your message goes to us by email through Resend, our email provider." : "Your message reaches us as an ordinary email."} We use your
              details only to reply. Ask us to delete them and we will.
            </p>
          </>
        )}
        <p className="biz-small">Last changed on December 22, 2026.</p>
      </article>
    </div>
  );
}
