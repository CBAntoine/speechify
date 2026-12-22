import type { Map as MLMap } from "maplibre-gl";

/** Points the camera at something. 0 means at once. */
type Fit = (duration: number) => void;

/**
 * Keeps a map framed on something while its box changes size (a phone turned sideways, a map
 * that starts out in a closed tab of somebody's website), until the visitor moves it.
 *
 * Any movement that isn't ours, or the resize's own, counts as theirs. MapLibre can't be asked:
 * its events don't say when a movement came from the mouse wheel.
 */
export function keepFramed(map: Pick<MLMap, "on" | "isMoving" | "getContainer">) {
  const box = map.getContainer();
  const size = () => `${box.clientWidth}x${box.clientHeight}`;
  let known = size();
  let fit: Fit | null = null;
  let starting = false; // inside our own call, which first ends whatever movement is under way
  let ours = false;

  const run = (duration: number) => {
    starting = true;
    fit?.(duration);
    starting = false;
    ours = map.isMoving();
  };
  map.on("movestart", () => {
    if (!starting && !ours && size() === known) fit = null;
  });
  map.on("moveend", () => {
    if (!starting) ours = false;
  });
  map.on("resize", () => {
    known = size();
    if (fit) run(0);
  });

  return {
    /** Moves there now, and stays framed on it. */
    frame(next: Fit, duration: number) {
      fit = next;
      run(duration);
    },
    /** Already there: just stay framed on it. */
    hold(next: Fit) {
      fit = next;
    },
    /** Going somewhere else: leave the camera alone when the size changes. */
    release() {
      fit = null;
    },
  };
}
