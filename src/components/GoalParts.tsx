/** What the 100% checklist and the trophy list have in common. */
import Link from "next/link";
import { shortDate } from "@/lib/format";
import { GOALS, refs } from "@/lib/goals";
import type { Goal, Trophy } from "@/lib/types";

/** The finds that help with a line, a few at a time. */
export function GoalLinks({ of }: { of: Pick<Goal | Trophy, "pins" | "counts"> }) {
  const all = refs(of);
  if (!all.length) return null;
  const links = all.map((r) => (
    <Link key={r.ref} href={r.href} prefetch={r.ref.includes("/") ? false : undefined}>
      {r.name}
    </Link>
  ));
  return (
    <div className="goal__links">
      {all.length <= 5 ? (
        links
      ) : (
        <details>
          <summary>All {all.length} places to look</summary>
          <div className="goal__links">{links}</div>
        </details>
      )}
    </div>
  );
}

/** A question, its answer, and for news: where it was reported and a name to link to. */
export type Question = [q: string, a: string, extra?: { id: string; source: { label: string; url: string } }];

export function Questions({ faq }: { faq: Question[] }) {
  return (
    <section aria-labelledby="faq" className="goal-faq">
      <h2 id="faq">Questions people ask</h2>
      <div>
        {faq.map(([q, a, extra]) => (
          <div key={q} id={extra?.id}>
            <h3>{q}</h3>
            <p>
              {a}
              {extra && (
                <>
                  {" "}
                  <a href={extra.source.url} target="_blank" rel="noopener noreferrer">
                    {extra.source.label}
                  </a>
                </>
              )}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Who the list comes from. Written up in our own words, from both. */
export function ListSources({ only }: { only: string }) {
  const sources = GOALS.sources.filter((s) => s.label.includes(only));
  return (
    <p className="fine goal-sources">
      Checked against{" "}
      {sources.map((s, i) => (
        <span key={s.url}>
          {i > 0 && " and "}
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            {s.label}
          </a>
          {s.date && ` (${shortDate(s.date)})`}
        </span>
      ))}
      , which agree on every number unless we say so. Written in our own words.
    </p>
  );
}
