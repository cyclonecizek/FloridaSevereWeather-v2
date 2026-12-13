// Match updates by expiration rather than day number. A rollover must not read
// like an upgrade or downgrade. Never infer an issuance from a fetch time.
export function time(v) {
  const s = String(v || "");
  if (/^\d{12}$/.test(s))
    return Date.UTC(
      +s.slice(0, 4),
      +s.slice(4, 6) - 1,
      +s.slice(6, 8),
      +s.slice(8, 10),
      +s.slice(10),
    );
  return typeof v === "number" ? v : Date.parse(s);
}
export function compareIssues(cache, record, now) {
  const rows = cache.filter((r) => r.until > now);
  if (
    !Number.isFinite(record.issue) ||
    !Number.isFinite(record.until) ||
    record.until <= now
  )
    return rows;
  if (
    rows.some(
      (r) =>
        r.key === record.key &&
        r.until === record.until &&
        r.issue === record.issue,
    )
  )
    return rows;
  const sorted = rows.concat(record).sort((a, b) => b.issue - a.issue);
  return sorted.filter(
    (r, i) =>
      sorted.slice(0, i).filter((x) => x.key === r.key && x.until === r.until)
        .length < 2,
  );
}
export function capture({ store, OL, S, pp, SITES, atPoint }) {
  let cache = [];
  try {
    const data = JSON.parse(store.get("v2.spc", "[]"));
    if (Array.isArray(data)) cache = data;
  } catch {}
  const changes = {};
  for (const o of OL) {
    const f = S.ol[o.k]?.features.find(
      (f) => pp(f, "issue") && pp(f, "expire"),
    );
    if (!f) continue;
    const issue = time(pp(f, "issue")),
      until = time(pp(f, "expire"));
    const values = Object.fromEntries(
      SITES.map((s) => [s.id, atPoint(o.k, s.lon, s.lat)?.v]),
    );
    cache = compareIssues(
      cache,
      { issue, until, key: o.k, values },
      Date.now(),
    );
    const rows = cache.filter((r) => r.key === o.k && r.until === until);
    if (rows.length === 2 && rows[0].issue === issue) changes[o.k] = rows;
  }
  store.set("v2.spc", JSON.stringify(cache));
  return changes;
}
