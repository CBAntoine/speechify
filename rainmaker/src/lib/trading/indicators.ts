// The sums the trading rules are built from. Every value at day i is worked
// out from days 0..i only, in order, so cutting the future off a price list
// never changes a number that was already there (the look-ahead check in
// checks.ts proves it on real rules). NaN means "not enough history yet".
// No server imports, so it's unit tested.

function blank(n: number): number[] {
  return new Array<number>(n).fill(NaN);
}

/** Simple moving average of the last `n` values. */
export function sma(x: number[], n: number): number[] {
  const out = blank(x.length);
  // Each day's window is added up afresh. A running total carries rounding from every earlier day,
  // so a price exactly on its average could fall either side depending on where the history starts:
  // the backtest and the bot would then disagree about the same evening.
  for (let i = n - 1; i < x.length; i++) {
    let sum = 0;
    for (let j = i - n + 1; j <= i; j++) sum += x[j];
    out[i] = sum / n;
  }
  return out;
}

/** Exponential moving average, started from the simple average of the first `n` values. */
export function ema(x: number[], n: number): number[] {
  const out = blank(x.length);
  if (x.length < n) return out;
  const k = 2 / (n + 1);
  let e = 0;
  for (let i = 0; i < n; i++) e += x[i];
  e /= n;
  out[n - 1] = e;
  for (let i = n; i < x.length; i++) {
    e = x[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

/** Wilder's RSI over `n` days (0 to 100; low means it has just fallen hard). */
export function rsi(x: number[], n: number): number[] {
  const out = blank(x.length);
  if (x.length <= n) return out;
  let up = 0;
  let down = 0;
  for (let i = 1; i <= n; i++) {
    const ch = x[i] - x[i - 1];
    if (ch > 0) up += ch;
    else down -= ch;
  }
  up /= n;
  down /= n;
  const at = () => (down === 0 ? (up === 0 ? 50 : 100) : 100 - 100 / (1 + up / down));
  out[n] = at();
  for (let i = n + 1; i < x.length; i++) {
    const ch = x[i] - x[i - 1];
    up = (up * (n - 1) + (ch > 0 ? ch : 0)) / n;
    down = (down * (n - 1) + (ch < 0 ? -ch : 0)) / n;
    out[i] = at();
  }
  return out;
}

/** The highest of the last `n` values, today included. */
export function rollMax(x: number[], n: number): number[] {
  const out = blank(x.length);
  for (let i = n - 1; i < x.length; i++) {
    let m = -Infinity;
    for (let j = i - n + 1; j <= i; j++) if (x[j] > m) m = x[j];
    out[i] = m;
  }
  return out;
}

/** The lowest of the last `n` values, today included. */
export function rollMin(x: number[], n: number): number[] {
  const out = blank(x.length);
  for (let i = n - 1; i < x.length; i++) {
    let m = Infinity;
    for (let j = i - n + 1; j <= i; j++) if (x[j] < m) m = x[j];
    out[i] = m;
  }
  return out;
}

/** Each day's move from the day before, as a fraction (0.01 is +1%). The first is NaN. */
export function changes(x: number[]): number[] {
  const out = blank(x.length);
  for (let i = 1; i < x.length; i++) out[i] = x[i] / x[i - 1] - 1;
  return out;
}

/** How much the last `n` values spread out (sample standard deviation). NaN while any of them is missing. */
export function rollStd(x: number[], n: number): number[] {
  const out = blank(x.length);
  for (let i = n - 1; i < x.length; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (Number.isNaN(x[j])) {
        ok = false;
        break;
      }
      sum += x[j];
    }
    if (!ok) continue;
    const mean = sum / n;
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) sq += (x[j] - mean) ** 2;
    out[i] = Math.sqrt(sq / (n - 1));
  }
  return out;
}

/** The middle of the last `n` values. NaN while any of them is missing. */
export function rollMedian(x: number[], n: number): number[] {
  const out = blank(x.length);
  // The window, kept in order, so each day costs one insert and one removal instead of a sort.
  const sorted: number[] = [];
  let missing = 0;
  const place = (v: number) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i])) missing++;
    else sorted.splice(place(x[i]), 0, x[i]);
    if (i >= n) {
      const old = x[i - n];
      if (Number.isNaN(old)) missing--;
      else sorted.splice(place(old), 1);
    }
    if (i < n - 1 || missing) continue;
    const m = n >> 1;
    out[i] = n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  }
  return out;
}

export function median(x: number[]): number {
  const s = x.filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function mean(x: number[]): number {
  let sum = 0;
  let n = 0;
  for (const v of x) {
    if (Number.isNaN(v)) continue;
    sum += v;
    n++;
  }
  return n ? sum / n : NaN;
}

/** How closely two lists move together, -1 to 1, over the places where both have a value. NaN with fewer than 20 of those. */
export function correlation(a: number[], b: number[]): number {
  let n = 0;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
    n++;
    sa += a[i];
    sb += b[i];
  }
  if (n < 20) return NaN;
  const ma = sa / n;
  const mb = sb / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
    cov += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  return va === 0 || vb === 0 ? NaN : cov / Math.sqrt(va * vb);
}

/** A repeatable stream of numbers from 0 up to (not including) 1, so "random" tests give the same answer every time. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A bell-curve number (mean 0, spread 1) from a seeded stream. */
export function gaussian(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
