/**
 * Sanity checks on numbers a student types: a value about 10x or more away from the other
 * trials in the same table column is usually a slipped decimal point or the wrong unit
 * (mL typed as L, mg as g). These are warnings only; the student's value is always kept.
 */
export type Outlier = { factor: number; direction: "high" | "low" };

const THRESHOLD = 8;

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * For each value, whether it stands far from the rest. Compares against the median of all the
 * values (robust to the one slip), so it needs at least three. Zeros and negative readings are
 * left out, since either can be real.
 */
export function outliers(values: readonly (number | null)[]): Map<number, Outlier> {
  const out = new Map<number, Outlier>();
  const positive = values.filter((v): v is number => v !== null && v > 0);
  if (positive.length < 3) return out;
  const typical = median(positive);
  values.forEach((v, i) => {
    if (v === null || v <= 0) return;
    const ratio = v / typical;
    if (ratio >= THRESHOLD) out.set(i, { factor: roundFactor(ratio), direction: "high" });
    else if (ratio <= 1 / THRESHOLD)
      out.set(i, { factor: roundFactor(1 / ratio), direction: "low" });
  });
  return out;
}

/** 10, 100, 1000 read as "a decimal point or unit"; other factors are shown roughly. */
function roundFactor(x: number): number {
  const power = Math.round(Math.log10(x));
  if (power >= 1 && Math.abs(x / 10 ** power - 1) < 0.35) return 10 ** power;
  return Math.round(x);
}

export function outlierMessage(o: Outlier): string {
  const size = o.direction === "high" ? "bigger" : "smaller";
  return `About ${o.factor.toLocaleString()}x ${size} than your other trials. Check the decimal point and the unit.`;
}
