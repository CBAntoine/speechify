import type { Metadata } from "next";
import "../biz.css";
import "./make.css";
import MapMaker from "@/components/tour/MapMaker";
import MapsHeader from "@/components/tour/MapsHeader";
import { TALKING_MAPS } from "@/lib/site";

const TITLE = "Make a map people can talk to";
const DESCRIPTION = "Paste a list of places and get a working talking map in a few minutes. Free to try, no account. Share it with a link.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/talking-maps/make" },
  openGraph: { type: "website", siteName: TALKING_MAPS.name, title: TITLE, description: DESCRIPTION, url: "/talking-maps/make" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function MakePage() {
  return (
    <div className="biz biz--wide">
      <MapsHeader />
      <header className="make-top">
        <h1>{TITLE}</h1>
        <p>List your places. A few minutes later you can ask the map about them out loud. It&apos;s free to try and there&apos;s no account to make.</p>
      </header>
      <MapMaker />
    </div>
  );
}
