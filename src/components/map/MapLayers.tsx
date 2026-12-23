"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { useExtras } from "@/lib/crew-client";
import { LOOKS, mapStore, useMapStore } from "@/lib/map-store";
import { useProgress } from "@/lib/progress";
import { REAL_PAGE, REAL_PLACES } from "@/lib/real-life";
import { CREW_PASS } from "@/lib/site";

/** The "Layers" button: how the map looks and what's drawn on it. */
export default function MapLayers() {
  const [open, setOpen] = useState(false);
  const [wantsExtra, setWantsExtra] = useState(false);
  const look = useMapStore((s) => s.look);
  const names = useMapStore((s) => s.names);
  const named = useMapStore((s) => s.named);
  const real = useMapStore((s) => s.real);
  const hideFound = useMapStore((s) => s.hideFound);
  const anyFound = useProgress((s) => s.found.size > 0);
  const extras = useExtras();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="layers" ref={box}>
      <button type="button" className={`map-tool ${open ? "is-on" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Map layers" title="Map layers">
        <Icon name="layers" size={18} />
      </button>
      {open && (
        <div className="layers__menu" role="group" aria-label="Map layers">
          <p className="layers__head">Map look</p>
          <div className="layers__looks" role="radiogroup" aria-label="Map look">
            {LOOKS.map((l) => {
              const locked = !!l.extra && !extras;
              return (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={look === l.id}
                  className={`look look--${l.id} ${look === l.id ? "is-on" : ""}`}
                  onClick={() => {
                    if (locked) return setWantsExtra(true);
                    mapStore.setLook(l.id);
                  }}
                >
                  <span className="look__swatch">{locked && <Icon name="crown" size={14} />}</span>
                  {l.name}
                </button>
              );
            })}
          </div>
          {wantsExtra && !extras && (
            <p className="layers__note">
              Blueprint, Heatwave and Noir come with the{" "}
              <Link href="/crew-pass">
                {CREW_PASS.name} ({CREW_PASS.price}, once)
              </Link>
              .
            </p>
          )}
          <label className="switch">
            <input type="checkbox" checked={names} onChange={(e) => mapStore.setNames(e.target.checked)} />
            <span>In-game place names</span>
          </label>
          <label className="switch">
            <input type="checkbox" checked={named} onChange={(e) => mapStore.setNamed(e.target.checked)} />
            <span>Shops, bars and buildings</span>
          </label>
          {named && <p className="layers__note">Zoom in to see them, with the game&apos;s street names. Rings are places, filled dots are finds.</p>}
          <label className="switch">
            <input type="checkbox" checked={real} onChange={(e) => mapStore.setReal(e.target.checked)} />
            <span>Real-life locations</span>
          </label>
          {real && (
            <p className="layers__note">
              {REAL_PLACES.length} real places the game borrows, marked with a camera. <Link href={REAL_PAGE}>See the list</Link>
            </p>
          )}
          {anyFound && (
            <label className="switch">
              <input type="checkbox" checked={hideFound} onChange={(e) => mapStore.setHideFound(e.target.checked)} />
              <span>Hide what I&apos;ve found</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
