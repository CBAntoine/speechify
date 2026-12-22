import type { TravelMode } from "@/lib/geo-utils";

/**
 * OSRM-compatible street routers. Set ROUTING_URL_DRIVING / _WALKING / _CYCLING to your own OSRM or a
 * paid provider. The defaults are the FOSSGIS public servers, which are meant for light use.
 */
export const ROUTERS: Record<TravelMode, string> = {
  driving: process.env.ROUTING_URL_DRIVING || "https://routing.openstreetmap.de/routed-car",
  walking: process.env.ROUTING_URL_WALKING || "https://routing.openstreetmap.de/routed-foot",
  cycling: process.env.ROUTING_URL_CYCLING || "https://routing.openstreetmap.de/routed-bike",
};
