export function fraction(values, cut) {
  const vs = values.filter(Number.isFinite);
  return {
    n: vs.length,
    p: vs.length ? vs.filter((x) => x >= cut).length / vs.length : null,
  };
}
export function scores(data, threshold = 0.5) {
  const rows = data.filter(
    ([p, y]) => Number.isFinite(p) && p >= 0 && p <= 1 && (y === 0 || y === 1),
  );
  const n = rows.length;
  if (!n) return null;
  const rate = rows.reduce((s, [p, y]) => s + y, 0) / n;
  const bs = rows.reduce((s, [p, y]) => s + (p - y) ** 2, 0) / n;
  const bins = Array.from({ length: 6 }, (_, i) =>
    rows.filter(([p]) => Math.round(5 * p) === i),
  );
  const div = (x, y) => (y ? x / y : null);
  function contingency(c) {
    const hits = rows.filter(([p, y]) => p >= c && y).length,
      fa = rows.filter(([p, y]) => p >= c && !y).length;
    const events = rows.filter(([p, y]) => y).length;
    return {
      POD: div(hits, events),
      FAR: div(fa, hits + fa),
      CSI: div(hits, events + fa),
      POFD: div(fa, n - events),
    };
  }
  return {
    n,
    bs,
    bss: rate > 0 && rate < 1 ? 1 - bs / (rate * (1 - rate)) : null,
    bins,
    contingency,
    ...contingency(threshold),
  };
}
