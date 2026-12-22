import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque";
import "./maps.css";
import { TALKING_MAPS } from "@/lib/site";

export const metadata: Metadata = {
  title: { default: TALKING_MAPS.name, template: `%s | ${TALKING_MAPS.name}` },
  applicationName: TALKING_MAPS.name,
};
export const viewport: Viewport = { themeColor: "#eaf6f6", colorScheme: "light" };

/** Talking maps of real places: the sales page and customers' own maps. No game branding in here. */
export default function MapsLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="maps">
      {children}
    </main>
  );
}
