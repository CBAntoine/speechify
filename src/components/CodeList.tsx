import type { SecretCode } from "@/lib/types";

/** Keypad codes, big enough to read from the sofa. */
export function CodeList({ codes }: { codes: SecretCode[] }) {
  if (!codes.length) return null;
  return (
    <ul className="codes">
      {codes.map((c) => (
        <li key={`${c.label}-${c.code}`} className="code">
          <small>{c.label}</small>
          <b>{c.code}</b>
          {c.note && <span>{c.note}</span>}
        </li>
      ))}
    </ul>
  );
}
