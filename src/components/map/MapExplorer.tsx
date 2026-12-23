"use client";

import { useEffect, useState, type ReactNode } from "react";
import GeoMap from "./GeoMap";
import MapLayers from "./MapLayers";
import MapPanel from "./MapPanel";
import SubmitFind from "./SubmitFind";
import RouteCard from "./RouteCard";
import VoiceGuide from "@/components/voice/VoiceGuide";
import { CATEGORIES, locationById, regionById } from "@/lib/data";
import { mapStore, useCamera, useMapStore } from "@/lib/map-store";
import { pointKey } from "@/lib/point-key";
import { progress } from "@/lib/progress";
import { peekProgress } from "@/lib/progress-all";
import { realById, realFocus } from "@/lib/real-life";
import { FEATURES } from "@/lib/site";
import { setItems, showItem } from "@/lib/spots";
import { showFromLink } from "@/lib/named-places";
import type { CategoryId } from "@/lib/types";
import { Icon } from "@/components/icons";

/**
 * Deep links: /?loc=<id> (&spot=<n> for one item of a set), /?region=<id>, /?cat=<type>, /?real=<id>, /?place=<key> for a shop or
 * building, /?street=<key> and /?places=<kind>&in=<district> on load; a selection keeps the URL shareable.
 */
function useUrlSync() {
  const selectedId = useMapStore((s) => s.selectedId);
  const selectedItem = useMapStore((s) => s.selectedItem);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const realId = useMapStore((s) => s.place?.realId);
  const named = useMapStore((s) => s.place?.named?.key);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const loc = params.get("loc");
    const region = params.get("region");
    const cat = params.get("cat");
    const real = params.get("real");
    if (cat && cat in CATEGORIES) {
      mapStore.setFilters({ categories: [cat as CategoryId] });
      mapStore.setSheet(true);
    }
    const item = loc && params.get("spot") ? setItems.byKey(pointKey(loc, Number(params.get("spot")))) : null;
    if (item) showItem(item);
    else if (loc && locationById(loc)) mapStore.selectLocation(loc);
    else if (region && regionById(region)) mapStore.selectRegion(region as NonNullable<ReturnType<typeof regionById>>["id"]);
    else if (real) {
      const place = realById(real);
      mapStore.showReal(place && realFocus(place)); // ?real=1 just switches them on
    } else void showFromLink(params);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("loc");
    url.searchParams.delete("spot");
    url.searchParams.delete("region");
    url.searchParams.delete("cat");
    url.searchParams.delete("real");
    url.searchParams.delete("place");
    // These two open a list. It's gone from the address once something else is.
    if (selectedId || selectedRegion || realId || named) for (const k of ["street", "places", "in"]) url.searchParams.delete(k);
    if (selectedId) {
      url.searchParams.set("loc", selectedId);
      if (selectedItem != null) url.searchParams.set("spot", String(selectedItem));
    } else if (selectedRegion) url.searchParams.set("region", selectedRegion);
    else if (realId) url.searchParams.set("real", realId);
    else if (named) url.searchParams.set("place", named);
    if (url.toString() !== window.location.href) window.history.replaceState(null, "", url);
  }, [selectedId, selectedItem, selectedRegion, realId, named]);
}

/** /?progress=CODE carries finds over from another device. Asks first: links get shared. */
function ProgressImport() {
  const [incoming, setIncoming] = useState<{ ids: string[]; fresh: number } | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("progress");
    if (!code) return;
    url.searchParams.delete("progress");
    window.history.replaceState(null, "", url);
    const found = peekProgress(code);
    if (found?.fresh) queueMicrotask(() => setIncoming(found));
  }, []);
  if (!incoming) return null;
  return (
    <div className="toast" role="alertdialog" aria-label="Add ticks from another device">
      <p>
        <strong>
          {incoming.fresh} {incoming.fresh === 1 ? "tick" : "ticks"} from another device.
        </strong>{" "}
        Add them to this one?
      </p>
      <button
        type="button"
        className="btn btn--sunset btn--sm"
        onClick={() => {
          progress.merge(incoming.ids);
          setIncoming(null);
        }}
      >
        Add them
      </button>
      <button type="button" className="text-btn" onClick={() => setIncoming(null)}>
        No thanks
      </button>
    </div>
  );
}

function PitchButton() {
  const pitched = useMapStore((s) => s.pitched);
  return (
    <button
      type="button"
      className={`map-tool ${pitched ? "is-on" : ""}`}
      onClick={() => mapStore.togglePitch()}
      aria-pressed={pitched}
      aria-label="Toggle 3D view"
      title="3D view"
    >
      <span className="map-tool__3d">3D</span>
    </button>
  );
}

/** Google Maps-style zoom pill. Touch screens pinch instead, so CSS hides it there. */
function ZoomButtons() {
  return (
    <div className="map-zoom" role="group" aria-label="Zoom">
      <button type="button" className="map-tool" onClick={() => mapStore.zoomIn()} aria-label="Zoom in" title="Zoom in">
        <Icon name="plus" size={18} />
      </button>
      <button type="button" className="map-tool" onClick={() => mapStore.zoomOut()} aria-label="Zoom out" title="Zoom out">
        <Icon name="minus" size={18} />
      </button>
    </div>
  );
}

/** Appears once the map is rotated or tilted; the red tip points north. Click to face north, flat. */
function Compass() {
  const { bearing, pitch } = useCamera();
  if (Math.abs(bearing) < 0.5 && pitch < 0.5) return null;
  return (
    <button type="button" className="map-tool map-compass" onClick={() => mapStore.resetNorth()} aria-label="Reset to north" title="Reset to north">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: `rotate(${-bearing}deg)` }}>
        <path d="M12 2.5 15.5 12h-7z" fill="#ff4f6d" />
        <path d="M12 21.5 8.5 12h7z" fill="currentColor" opacity="0.75" />
      </svg>
    </button>
  );
}

export default function MapExplorer({
  variant = "home",
  editMode = false,
  ticker,
}: {
  variant?: "home" | "full";
  editMode?: boolean;
  ticker?: ReactNode;
}) {
  useUrlSync();
  useEffect(() => mapStore.restoreSettings(), []);
  return (
    <section className={`explorer explorer--${variant}`} id="map" aria-label="Interactive map">
      <GeoMap editMode={editMode} />
      <MapPanel headingLevel={variant === "home" ? 1 : 1} />
      <div className="map-tools" role="toolbar" aria-label="Map tools">
        <button type="button" className="map-tool" onClick={() => mapStore.home()} aria-label="Reset view" title="Reset view">
          <Icon name="target" size={18} />
        </button>
        <PitchButton />
        <MapLayers />
        {FEATURES.submissions && (
          <button type="button" className="map-tool" onClick={() => mapStore.startPicking()} aria-label="Pin a find" title="Pin a find">
            <Icon name="pinPlus" size={18} />
          </button>
        )}
        <ZoomButtons />
        <Compass />
      </div>
      <RouteCard />
      <ProgressImport />
      <p className="map-credit">Real-world Florida as Leonida&apos;s stand-in · in-game layout differs · zones approximate</p>
      {editMode && <p className="edit-flag">Curator mode: click the map to copy coordinates</p>}
      <VoiceGuide />
      {ticker}
      <SubmitFind />
    </section>
  );
}
