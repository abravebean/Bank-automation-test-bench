// Statistics for honest Bug Hunt numbers. Everything is seeded, so the same runs always give
// the same intervals (a reviewer can reproduce every number in a report).
//
//   bootstrapMeanCI   95% percentile-bootstrap interval for a mean across runs (recall per run)
//   wilson            95% Wilson score interval for a proportion (a bug found in k of n runs,
//                     or pooled found / in scope); well behaved at 0 and n, unlike mean ± 2·SD
//   pairedComparison  two configs scored on the same bugs: per-bug difference in detection
//                     rate, a paired bootstrap interval for the mean difference, and an exact
//                     two-sided sign test over the bugs where they differ
//   rng, betaSample   seeded generator and Beta draws (the arena planter's Thompson sampling)

/** mulberry32: small, fast, seedable. Returns () => float in [0, 1). */
function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Gamma(shape, 1) by Marsaglia-Tsang (shape < 1 boosted). */
function gammaSample(shape, rand) {
  if (shape < 1) return gammaSample(shape + 1, rand) * rand() ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x;
    let v;
    do {
      x = normal(rand);
      v = 1 + c * x;
    } while (v <= 0);
    v = v ** 3;
    const u = rand();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function betaSample(alpha, beta, rand) {
  const x = gammaSample(alpha, rand);
  const y = gammaSample(beta, rand);
  return x / (x + y);
}

const round = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 95% percentile bootstrap CI of the mean. With one value (or all equal) the interval is that
 * value: the data show no spread, which the report says rather than inventing one.
 */
function bootstrapMeanCI(values, { resamples = 10_000, seed = 42, level = 0.95 } = {}) {
  const xs = values.filter(Number.isFinite);
  if (!xs.length) return { mean: null, lo: null, hi: null, n: 0 };
  const rand = rng(seed);
  const means = new Float64Array(resamples);
  for (let r = 0; r < resamples; r++) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(rand() * xs.length)];
    means[r] = s / xs.length;
  }
  means.sort();
  const a = (1 - level) / 2;
  return { mean: round(mean(xs)), lo: round(quantile(means, a)), hi: round(quantile(means, 1 - a)), n: xs.length };
}

/** 95% Wilson score interval for k successes in n trials. */
function wilson(k, n, z = 1.959964) {
  if (!n) return { p: null, lo: null, hi: null, k, n };
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { p: round(p), lo: round(Math.max(0, centre - half)), hi: round(Math.min(1, centre + half)), k, n };
}

function binomTwoSided(k, n) {
  // Exact two-sided sign test p-value: P(X <= min(k, n-k)) * 2 under Binomial(n, 0.5), capped at 1.
  if (!n) return 1;
  const m = Math.min(k, n - k);
  let tail = 0;
  let c = 1; // C(n, 0)
  for (let i = 0; i <= m; i++) {
    tail += c;
    c = (c * (n - i)) / (i + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}

/**
 * Compares config A and B on the same bugs.
 * @param {Record<string, number>} rateA  bug id -> detection rate in [0, 1] (found in k of n runs)
 * @param {Record<string, number>} rateB
 */
function pairedComparison(rateA, rateB, { resamples = 10_000, seed = 42 } = {}) {
  const ids = [...new Set([...Object.keys(rateA), ...Object.keys(rateB)])].sort();
  const diffs = ids.map((id) => (rateA[id] ?? 0) - (rateB[id] ?? 0));
  const ci = bootstrapMeanCI(diffs, { resamples, seed });
  const aBetter = diffs.filter((d) => d > 0).length;
  const bBetter = diffs.filter((d) => d < 0).length;
  return {
    bugs: ids.length,
    meanDifference: ci.mean,
    ci95: [ci.lo, ci.hi],
    aBetterOn: aBetter,
    bBetterOn: bBetter,
    ties: ids.length - aBetter - bBetter,
    signTestP: round(binomTwoSided(aBetter, aBetter + bBetter)),
  };
}

module.exports = { rng, betaSample, bootstrapMeanCI, wilson, pairedComparison, binomTwoSided, round };
