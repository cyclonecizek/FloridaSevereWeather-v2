// WPC high-resolution CODSUS (ASUS02), via Iowa Environmental Mesonet.
// https://www.wpc.ncep.noaa.gov/html/read_coded_bull_hr.shtml
const types = {
  WARM: "Warm front",
  COLD: "Cold front",
  STNRY: "Stationary front",
  OCFNT: "Occluded front",
  TROF: "Trough / boundary",
  LOWS: "Low",
  HIGHS: "High",
};
const minute = 60000;
const project = ([w, s, e, n], [lon, lat]) => [
  (lon - w) / (e - w),
  (n - lat) / (n - s),
];
const inside = ([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1;
function intersects([x, y], [u, v]) {
  let a = 0,
    b = 1;
  for (const [p, d] of [
    [x, u - x],
    [y, v - y],
  ]) {
    if (!d) {
      if (p < 0 || p > 1) return false;
      continue;
    }
    const start = -p / d,
      end = (1 - p) / d;
    a = Math.max(a, Math.min(start, end));
    b = Math.min(b, Math.max(start, end));
  }
  return a <= b;
}
export function surface(text, bounds, now) {
  let latest = null;
  for (const block of text.split(/(?=ASUS\d\d KWBC)/)) {
    if (!block.startsWith("ASUS02 KWBC")) continue;
    const match = block.match(/\bVALID\s+(\d\d)(\d\d)(\d\d)Z\b/);
    if (!match) continue;
    const year =
      Number(block.slice(0, match.index).match(/\b(20\d\d)\s*$/)?.[1]) ||
      new Date(now).getUTCFullYear();
    const at = Date.UTC(year, +match[1] - 1, +match[2], +match[3]);
    if (at > now || now - at > 360 * minute || at <= latest?.at) continue;
    const marks = [];
    const fields = block
      .slice(match.index + match[0].length)
      .split("$$")[0]
      .trim()
      .split(/\s+(?=[A-Z])/);
    if (
      !fields.some((t) => /^HIGHS\s/.test(t)) ||
      !fields.some((t) => /^LOWS\s/.test(t))
    )
      continue;
    for (const field of fields) {
      const [kind, ...tokens] = field.trim().split(/\s+/);
      if (!Object.hasOwn(types, kind)) continue;
      const points = [];
      for (const [i, code] of tokens.entries()) {
        if (!/^\d{7}$/.test(code)) continue;
        const point = project(bounds, [
          -Number(code.slice(3)) / 10,
          Number(code.slice(0, 3)) / 10,
        ]);
        if (kind === "LOWS" || kind === "HIGHS") {
          if (inside(point) && /^\d{3,4}$/.test(tokens[i - 1]))
            marks.push({ kind, points: [point], label: tokens[i - 1] });
        } else points.push(point);
      }
      if (points.some((p, i) => i > 0 && intersects(points[i - 1], p)))
        marks.push({ kind, points });
    }
    latest = {
      at,
      marks,
      names: [...new Set(marks.map((m) => types[m.kind]))],
    };
  }
  return latest;
}
// IEM returns the nearest volume from each radar. Select distinct cores for
// legibility and reject scans more than six minutes from the image time.
export function cells(data, bounds, at) {
  if (!Array.isArray(data?.features)) return null;
  const found = [];
  for (const f of data.features) {
    const p = f?.properties;
    if (
      f?.geometry?.type !== "Point" ||
      !p ||
      !Array.isArray(f.geometry.coordinates)
    )
      continue;
    const valid = Date.parse(p.valid);
    if (
      !Number.isFinite(valid) ||
      Math.abs(valid - at) > 6 * minute ||
      !Number.isFinite(p.max_dbz) ||
      p.max_dbz < 35 ||
      p.max_dbz > 95
    )
      continue;
    const point = project(bounds, f.geometry.coordinates);
    if (!inside(point)) continue;
    const id = [p.nexrad, p.storm_id]
      .filter((v) => /^[A-Z0-9]{1,4}$/.test(v || ""))
      .join(" ");
    found.push({
      kind: "cell",
      points: [point],
      label: id + " · " + p.max_dbz + " dBZ",
      peak: p.max_dbz,
      valid,
    });
  }
  const selected = [];
  for (const mark of found.sort(
    (a, b) =>
      b.peak - a.peak || Math.abs(a.valid - at) - Math.abs(b.valid - at),
  )) {
    const [x, y] = mark.points[0];
    if (
      selected.some(
        (m) =>
          Math.hypot((m.points[0][0] - x) * 694, (m.points[0][1] - y) * 492) <
          55,
      )
    )
      continue;
    selected.push(mark);
    if (selected.length === 3) break;
  }
  return selected;
}
const iem = "https://mesonet.agron.iastate.edu";
export async function weatherLayers(bounds, now, minutes, signal) {
  const front = fetch(
    iem + "/cgi-bin/afos/retrieve.py?pil=CODSUS&limit=6&fmt=text",
    { signal, cache: "no-store" },
  )
    .then(async (r) => (r.ok ? surface(await r.text(), bounds, now) : null))
    .catch(() => null);
  const echoes = await Promise.all(
    minutes.map(async (m) => {
      const at = now - m * minute;
      try {
        const valid = new Date(Math.floor(at / (5 * minute)) * 5 * minute)
          .toISOString()
          .replace(".000Z", "Z");
        const r = await fetch(iem + "/geojson/nexrad_attr.py?valid=" + valid, {
          signal,
        });
        return r.ok ? cells(await r.json(), bounds, at) : null;
      } catch {
        return null;
      }
    }),
  );
  return { analysis: await front, echoes };
}
export function radarCopy(
  frames,
  analysis,
  et,
  hideFronts = false,
  hideCells = false,
) {
  const matched = frames.filter((f) => f.cells != null);
  const marked = matched.filter((f) => f.cells.length);
  const most = Math.max(
    0,
    ...marked.flatMap((f) => f.cells.map((c) => c.peak)),
  );
  const boundary = !hideFronts && analysis?.names.join(", ");
  const valid = analysis ? et(analysis.at) + " ET" : "";
  const rows = [
    hideFronts
      ? ["Observations", "NEXRAD composite · Approximate frame times"]
      : [
          "Surface analysis",
          !analysis
            ? "WPC analysis unavailable"
            : (boundary || "No features plotted here") + " · " + valid,
        ],
    hideCells
      ? ["Timing", "The loop shows recent observations only."]
      : [
          "Radar cells",
          most
            ? "Peak of " + most + " dBZ among highlighted cells in this loop."
            : !matched.length
              ? "Cell data unavailable"
              : "No cells selected in the available scans.",
        ],
    [
      "Interpretation",
      !hideCells && most
        ? "Rings mark radar echoes. Rotation and severity are unconfirmed."
        : "Review current radar and warnings for changes.",
    ],
  ];
  const auto = [
    "Here’s the recent radar loop.",
    boundary
      ? "The " +
        valid +
        " analysis shows " +
        new Intl.ListFormat("en").format(
          analysis.names.map(
            (name) =>
              (name === "Occluded front" ? "an " : "a ") +
              name.toLowerCase().replace(" / ", " or "),
          ),
        ) +
        " in this area."
      : "",
    !hideCells && most
      ? "Peak reflectivity among the highlighted cells reached " +
        most +
        " D B Z. A circle does not confirm rotation."
      : "Check the latest radar and local warnings for updates.",
  ]
    .filter(Boolean)
    .join(" ");
  return { rows, auto };
}
