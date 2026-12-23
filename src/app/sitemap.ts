import type { MetadataRoute } from "next";
import { BASICS_PAGE } from "@/lib/basics.ts";
import { LOCATIONS, NEWS, REGIONS } from "@/lib/data";
import { CHECKLIST_PAGE, TROPHY_PAGE } from "@/lib/goals";
import { MISSABLES_PAGE } from "@/lib/missables.ts";
import { liveHubs } from "@/lib/hubs";
import { AREA_PAGES, CITY_PAGES, ELSEWHERE, KIND_PAGES, PLACES_PAGE, STREETS_PAGE, cityPath } from "@/lib/place-pages";
import { REAL_PAGE } from "@/lib/real-life";
import { MAPS } from "@/lib/server/maps";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date(NEWS.updatedAt);
  const page = (path: string, priority: number, changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] = "daily") => ({
    url: `${SITE.url}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  });
  return [
    page("/", 1),
    page("/map", 0.9),
    page("/news", 0.9, "hourly"),
    page("/tips", 0.8),
    page("/guides", 0.8),
    ...liveHubs().map((h) => page(`/${h.slug}`, 0.9)),
    page(BASICS_PAGE, 0.9, "weekly"),
    page(CHECKLIST_PAGE, 0.9, "weekly"),
    page(TROPHY_PAGE, 0.9, "weekly"),
    page(MISSABLES_PAGE, 0.9, "weekly"),
    page(REAL_PAGE, 0.9, "weekly"),
    ...[...CITY_PAGES, ELSEWHERE].map((c) => page(cityPath(c), 0.6, "monthly")),
    page(PLACES_PAGE, 0.8, "weekly"),
    page(STREETS_PAGE, 0.8, "weekly"),
    ...[...KIND_PAGES, ...AREA_PAGES].map((p) => page(`${PLACES_PAGE}/${p.slug}`, 0.6, "weekly")),
    page("/talking-maps", 0.5, "monthly"),
    page("/talking-maps/make", 0.5, "monthly"),
    ...MAPS.filter((m) => m.listed).map((m) => page(`/m/${m.slug}`, 0.4, "monthly")),
    page("/crew-pass", 0.5, "weekly"),
    page("/about", 0.3, "monthly"),
    ...REGIONS.map((r) => page(`/regions/${r.id}`, 0.7)),
    ...LOCATIONS.map((l) => ({
      url: `${SITE.url}/locations/${l.id}`,
      lastModified: new Date(l.updatedAt ?? l.addedAt),
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
