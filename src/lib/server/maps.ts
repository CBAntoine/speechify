import "server-only";
import maps from "@data/maps";
import type { TalkingMap } from "@/lib/tour-map";

/** Every talking map in data/maps. Each page carries only its own. */
export const MAPS = maps as TalkingMap[];
export const mapBySlug = (slug: string) => MAPS.find((m) => m.slug === slug);
