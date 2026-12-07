"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { compactUsdFor, dayWords, monthWords, ratio, togetherWords, usd } from "@/lib/trading/words";

// The Trading lab's charts. One accent colour for the thing being tested,
// grey for what it's compared with, hairline grids, and every number also
// reachable without hovering (a label, a legend or the table underneath).
// Colours are the --tl-* variables in globals.css, so light and dark each
// get their own steps.

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.round(el.getBoundingClientRect().width));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Round numbers to put on an axis between two values. */
function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo || 1) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-9; t += step) out.push(Number(t.toPrecision(12)));
  return out;
}

// ── Value over time ───────────────────────────────────────────

export interface LineSeries {
  name: string;
  values: number[];
  /** main: what's being tested. ref: what it's compared with. */
  tone: "main" | "ref";
}

/**
 * An account's value over time, with what it's compared with in grey.
 * Point at it (or use the arrow keys) for a date's values; the table under
 * it has the same numbers.
 */
export function LineChart({ dates, series, label, height = 220 }: { dates: string[]; series: LineSeries[]; label: string; height?: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const n = dates.length;

  const scale = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series)
      for (const v of s.values) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    if (!Number.isFinite(lo)) return { lo: 0, hi: 1, ticks: [] as number[] };
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
    return { lo: lo - pad, hi: hi + pad, ticks: niceTicks(lo - pad, hi + pad, 3) };
  }, [series]);
  // An account that has hardly moved yet still gets axis labels that differ from each other, and room for them.
  const money = useMemo(() => compactUsdFor(scale.ticks), [scale]);
  const longest = scale.ticks.reduce((len, t) => Math.max(len, money(t).length), 0);
  const m = { top: 12, right: 60 + Math.max(0, longest - 6) * 7, bottom: 24, left: 48 + Math.max(0, longest - 6) * 7 };
  const w = Math.max(0, width - m.left - m.right);
  const h = height - m.top - m.bottom;

  const xTicks = useMemo(() => {
    const out: { i: number; text: string }[] = [];
    for (let i = 1; i < n; i++) if (dates[i].slice(0, 4) !== dates[i - 1].slice(0, 4)) out.push({ i, text: dates[i].slice(0, 4) });
    if (out.length >= 2) return out;
    out.length = 0;
    for (let i = 1; i < n; i++) {
      const mo = dates[i].slice(5, 7);
      if (mo !== dates[i - 1].slice(5, 7) && ["01", "04", "07", "10"].includes(mo)) out.push({ i, text: monthWords(dates[i]) });
    }
    return out;
  }, [dates, n]);

  const months = useMemo(() => {
    const ends: number[] = [];
    for (let i = 0; i < n; i++) if (i === n - 1 || dates[i].slice(0, 7) !== dates[i + 1].slice(0, 7)) ends.push(i);
    return ends.length > 36 ? ends.filter((i, k) => k === ends.length - 1 || ["03", "06", "09", "12"].includes(dates[i].slice(5, 7))) : ends;
  }, [dates, n]);

  if (!n || !series.length) return null;
  const x = (i: number) => m.left + (n <= 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v: number) => m.top + h - ((v - scale.lo) / (scale.hi - scale.lo || 1)) * h;
  const path = (values: number[]) => values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const ends = series.map((s) => y(s.values[n - 1]));
  // Two end labels that would sit on top of each other: only the one being tested keeps its label.
  const crowded = series.length > 1 && Math.abs(ends[0] - ends[1]) < 15;
  let lastTickX = -Infinity;

  const pick = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (n - 1)))));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" ? -1 : 1);
      setAt((cur) => Math.max(0, Math.min(n - 1, (cur ?? n - 1) + step)));
    } else if (e.key === "Home") setAt(0);
    else if (e.key === "End") setAt(n - 1);
    else if (e.key === "Escape") setAt(null);
  };
  const summary = series.map((s) => `${s.name}: ${usd(s.values[0])} to ${usd(s.values[n - 1])}`).join("; ");

  return (
    <div className="tl-viz">
      {series.length > 1 && (
        <div className="tl-legend">
          {series.map((s) => (
            <span key={s.name}>
              <i className={`tl-key t-${s.tone}`} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div ref={box} className="tl-plot" style={{ height }} tabIndex={0} role="group" aria-label={`${label}. ${summary}. Left and right arrow keys read each date.`} onKeyDown={onKey} onBlur={() => setAt(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={`${label}. ${summary}.`}>
            {scale.ticks.map((t) => (
              <g key={t}>
                <line x1={m.left} x2={m.left + w} y1={y(t)} y2={y(t)} className="tl-grid" />
                <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tl-tick">
                  {money(t)}
                </text>
              </g>
            ))}
            <line x1={m.left} x2={m.left + w} y1={m.top + h} y2={m.top + h} className="tl-axis" />
            {xTicks.map((t) => {
              const px = x(t.i);
              if (px - lastTickX < 56 || px > m.left + w - 16) return null;
              lastTickX = px;
              return (
                <g key={t.i}>
                  <line x1={px} x2={px} y1={m.top + h} y2={m.top + h + 4} className="tl-axis" />
                  <text x={px} y={m.top + h + 16} textAnchor="middle" className="tl-tick">
                    {t.text}
                  </text>
                </g>
              );
            })}
            {[...series].reverse().map((s) => (
              <path key={s.name} d={path(s.values)} className={`tl-line t-${s.tone}`} />
            ))}
            {series
              .map((s, k) => ({ s, k }))
              .reverse()
              .map(({ s, k }) => (
                <g key={s.name}>
                  <circle cx={x(n - 1)} cy={ends[k]} r={4} className={`tl-dot t-${s.tone}`} />
                  {(!crowded || s.tone === "main") && (
                    <text x={x(n - 1) + 9} y={ends[k]} dy="0.32em" className="tl-end">
                      {money(s.values[n - 1])}
                    </text>
                  )}
                </g>
              ))}
            {at !== null && (
              <g>
                <line x1={x(at)} x2={x(at)} y1={m.top} y2={m.top + h} className="tl-cross" />
                {[...series].reverse().map((s) => (
                  <circle key={s.name} cx={x(at)} cy={y(s.values[at])} r={4} className={`tl-dot t-${s.tone}`} />
                ))}
              </g>
            )}
            <rect x={m.left} y={m.top} width={w} height={h} fill="transparent" style={{ touchAction: "pan-y" }} onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setAt(null)} />
          </svg>
        )}
        {at !== null && width > 0 && (
          <div className="tl-tip" style={x(at) > width * 0.58 ? { right: width - x(at) + 12, top: m.top } : { left: x(at) + 12, top: m.top }}>
            <div className="tl-tip-head">{dayWords(dates[at])}</div>
            {series.map((s) => (
              <div key={s.name} className="tl-tip-row">
                <i className={`tl-key t-${s.tone}`} />
                <b>{usd(s.values[at])}</b>
                <span>{s.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="tl-numbers">
        <summary>See the numbers</summary>
        <div className="table-scroll">
          <table className="table tl-table">
            <thead>
              <tr>
                <th>End of</th>
                {series.map((s) => (
                  <th key={s.name} className="tl-r">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map((i) => (
                <tr key={i}>
                  <td>{monthWords(dates[i])}</td>
                  {series.map((s) => (
                    <td key={s.name} className="tl-r">
                      {usd(s.values[i])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

// ── How closely funds move together ───────────────────────────

const short = (symbol: string) => symbol.split("/")[0];

function heat(c: number | null): string {
  if (c === null) return "transparent";
  return `color-mix(in oklab, var(${c >= 0 ? "--tl-pos" : "--tl-neg"}) ${Math.round(Math.min(1, Math.abs(c)) * 100)}%, var(--tl-mid))`;
}

/**
 * Every pair of funds, coloured by how closely their daily moves go
 * together: blue for together, red for opposite, grey for unrelated. Tap a
 * fund's name for its row as a list.
 */
export function Heatmap({ symbols, m }: { symbols: string[]; m: (number | null)[][] }) {
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(symbols[0]);
  const [tip, setTip] = useState<{ i: number; j: number; x: number; y: number } | null>(null);
  const p = Math.max(0, symbols.indexOf(picked));
  const others = symbols
    .map((s, j) => ({ s, c: m[p]?.[j] ?? null }))
    .filter((r) => r.s !== symbols[p])
    .sort((a, b) => (b.c ?? -2) - (a.c ?? -2));

  const show = (e: PointerEvent<HTMLElement>, i: number, j: number) => {
    const b = root.current?.getBoundingClientRect();
    if (!b) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ i, j, x: Math.max(96, Math.min(b.width - 96, r.left - b.left + r.width / 2)), y: r.top - b.top });
  };

  return (
    <div className="tl-viz" ref={root}>
      <div className="tl-scale" aria-hidden>
        <span>−1 opposite</span>
        <i />
        <span>+1 together</span>
      </div>
      <div className="tl-heat-scroll">
        <div className="tl-heat" style={{ gridTemplateColumns: `46px repeat(${symbols.length}, minmax(15px, 1fr))` }} onPointerLeave={() => setTip(null)}>
          <span />
          {symbols.map((s) => (
            <span key={s} className="tl-heat-col" aria-hidden>
              {short(s)}
            </span>
          ))}
          {symbols.map((row, i) => (
            <Fragment key={row}>
              <button type="button" className="tl-heat-row" aria-pressed={i === p} aria-label={`${short(row)}: show how it moves with the others`} onClick={() => setPicked(row)}>
                {short(row)}
              </button>
              {symbols.map((col, j) => (
                <span key={col} className="tl-heat-cell" data-on={tip?.i === i && tip?.j === j ? "" : undefined} style={{ background: heat(m[i][j]) }} onPointerEnter={(e) => show(e, i, j)} onPointerDown={(e) => show(e, i, j)} onClick={() => setPicked(row)} />
              ))}
            </Fragment>
          ))}
        </div>
      </div>
      {tip && (
        <div className="tl-tip above" style={{ left: tip.x, top: tip.y - 8 }}>
          <div className="tl-tip-row">
            <b>{ratio(m[tip.i][tip.j])}</b>
            <span>
              {short(symbols[tip.i])} and {short(symbols[tip.j])}
            </span>
          </div>
          <div className="tl-tip-head">{tip.i === tip.j ? "a fund against itself" : togetherWords(m[tip.i][tip.j])}</div>
        </div>
      )}
      <div className="tl-heat-read">
        <div className="small" style={{ marginBottom: 6 }}>
          <b>{short(symbols[p])}</b> against each of the others, closest first. Tap a name on the left of the map to change it.
        </div>
        <div className="table-scroll tl-short">
          <table className="table tl-table">
            <thead>
              <tr>
                <th>Fund</th>
                <th className="tl-r">Moves with {short(symbols[p])}</th>
                <th>In words</th>
              </tr>
            </thead>
            <tbody>
              {others.map((r) => (
                <tr key={r.s}>
                  <td>
                    <span className="tl-swatch" style={{ background: heat(r.c) }} />
                    {short(r.s)}
                  </td>
                  <td className="tl-r">{ratio(r.c)}</td>
                  <td className="muted">{togetherWords(r.c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── How many are left after each gate ─────────────────────────

/** Horizontal bars from one baseline, the count at each bar's end. Hover or focus a row for what happened there. */
export function FunnelBars({ rows }: { rows: { label: string; value: number; tip: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="tl-viz tl-funnel" role="list">
      {rows.map((r, k) => (
        <div key={k} className="tl-funnel-row" role="listitem" tabIndex={0} aria-label={`${r.label}: ${r.value}. ${r.tip}`}>
          <span className="tl-funnel-label">{r.label}</span>
          <span className="tl-funnel-track">
            <i style={{ width: `calc((100% - 44px) * ${(r.value / max).toFixed(4)})` }} />
            <b>{r.value}</b>
          </span>
          <span className="tl-funnel-tip" role="tooltip">
            {r.tip}
          </span>
        </div>
      ))}
    </div>
  );
}

// ── Figures ───────────────────────────────────────────────────

/** One headline number with its label, and optionally a line of context or a small trend. */
export function Tile({ label, value, sub, children }: { label: string; value: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="tl-tile">
      <div className="tl-tile-k">{label}</div>
      <div className="tl-tile-v">{value}</div>
      {sub && <div className="tl-tile-s">{sub}</div>}
      {children}
    </div>
  );
}

/** A small trend for a tile: the earlier stretch in grey, the later one in the accent colour. No axes; the tile's numbers say what it shows. */
export function Spark({ parts, width = 132, height = 34 }: { parts: { values: number[]; tone: "main" | "ref" }[]; width?: number; height?: number }) {
  const all = parts.flatMap((p) => p.values);
  if (all.length < 2) return null;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const px = (i: number) => 2 + (i / (all.length - 1)) * (width - 4);
  const py = (v: number) => height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6);
  let start = 0;
  return (
    <svg width={width} height={height} className="tl-spark" aria-hidden>
      {parts.map((p, k) => {
        // Each stretch starts where the one before it ended, so the line is unbroken.
        const from = k === 0 ? 0 : start - 1;
        const pts = all.slice(from, start + p.values.length).map((v, i) => `${px(from + i).toFixed(1)},${py(v).toFixed(1)}`);
        start += p.values.length;
        return <polyline key={k} points={pts.join(" ")} className={`tl-line t-${p.tone}`} />;
      })}
    </svg>
  );
}
