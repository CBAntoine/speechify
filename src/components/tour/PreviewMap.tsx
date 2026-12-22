"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { lockedFile, readShort, unlock } from "@/lib/locked-map";
import { MOST_PLACES, PREVIEW_PLACES, unpackMap, type TalkingMap as TalkingMapData } from "@/lib/tour-map";
import TalkingMap from "./TalkingMap";

/** A map we prepared: the short link opens a locked file on our site. */
async function openShort(id: string, key: string): Promise<string> {
  const res = await fetch(lockedFile(id)).catch(() => null);
  return (res?.ok && (await unlock(await res.arrayBuffer(), key))) || "";
}

/** Shows the map that's written into the link itself, or the one a short link unlocks. */
export default function PreviewMap() {
  const [found, setFound] = useState<{ map: TalkingMapData; hash: string } | null | undefined>(undefined);
  useEffect(() => {
    const read = async () => {
      const short = readShort(window.location.hash.slice(1));
      const hash = short ? await openShort(short.id, short.key) : window.location.hash.slice(1);
      const map = await unpackMap(hash, short ? MOST_PLACES : PREVIEW_PLACES);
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
        <h1>There&apos;s no map at this link</h1>
        <p>Part of the link may have been cut off when it was copied, or the map has been taken down. Ask for it again, or make one of your own.</p>
        <Link className="kit-btn" href="/talking-maps/make">
          Make a map
        </Link>
      </div>
    );
  return (
    <TalkingMap
      key={found.hash}
      map={found.map}
      variant="page"
      credit={
        <>
          A free preview. <Link href="/talking-maps#price">Put it on your website</Link>
          {found.map.places.length <= PREVIEW_PLACES && (
            <>
              {" "}
              or <a href={`/talking-maps/make#${found.hash}`}>change it</a>
            </>
          )}
          .
        </>
      }
    />
  );
}
