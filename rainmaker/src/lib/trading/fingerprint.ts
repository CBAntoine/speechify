// A fingerprint: a short code worked out from a result and what went into
// it. The same prices, settings and rules always give the same code, so two
// runs can be told apart at a glance and a saved result can be matched to
// the run that made it. No server imports, so it's unit tested.

function canon(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") return Number.isFinite(v) ? String(Number(v.toPrecision(9))) : "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(",")}}`;
  }
  return "null";
}

function fnv(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Ten letters and digits that change whenever anything in `value` does. */
export function fingerprint(value: unknown): string {
  const text = canon(value);
  return (fnv(text, 0x811c9dc5).toString(16).padStart(8, "0") + fnv(text, 0x9747b28c).toString(16).padStart(8, "0")).slice(0, 10);
}
