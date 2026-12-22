"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { unpackMap, type TalkingMap as TalkingMapData } from "@/lib/tour-map";
import TalkingMap from "./TalkingMap";

/** Shows the map that's written into the link itself. Nothing about it reaches our server. */
export default function PreviewMap() {
  const [found, setFound] = useState<{ map: TalkingMapData; hash: string } | null | undefined>(undefined);
  useEffect(() => {
    const read = async () => {
      const hash = window.location.hash.slice(1);
      const map = await unpackMap(hash);
      setFound(map ? { map, hash } : null);
      if (map) document.title = `${map.name} (preview)`;
    };
    void read();
    const again = () => void read();
    window.addEventListener("hashchange", again);
    return () => window.removeEventListener("hashchange", again);
  }, []);

  if (found === undefined) return <p className="preview-note">Opening the map…</p>;
  if (!found)
    return (
      <div className="preview-note">
        <h1>This link doesn&apos;t hold a map</h1>
        <p>Part of it may have been cut off when it was copied. Ask for it again, or make a map of your own.</p>
        <p>
          <Link href="/talking-maps/make">Make a map</Link>
        </p>
      </div>
    );
  return (
    <TalkingMap
      key={found.hash}
      map={found.map}
      variant="page"
      credit={
        <>
          A free preview. <Link href="/talking-maps#price">Put it on your website</Link> or <a href={`/talking-maps/make#${found.hash}`}>change it</a>.
        </>
      }
    />
  );
}
