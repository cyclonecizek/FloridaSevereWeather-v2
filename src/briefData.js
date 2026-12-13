import { time } from "./trends.js";
const hour = 3600000;
export function et(t, detail = "stamp") {
  const opts =
    detail === "date"
      ? { weekday: "short", month: "short", day: "numeric" }
      : detail === "time"
        ? { hour: "numeric", minute: "2-digit" }
        : {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          };
  return new Date(t).toLocaleString("en-US", {
    timeZone: "America/New_York",
    ...opts,
  });
}
export const missing = "Data unavailable";
export const narrative = (s) =>
  s.script ??
  s.auto ??
  [s.title, ...s.rows.map((r) => r.filter(Boolean).join(". "))]
    .filter(Boolean)
    .join(". ")
    .replace(/\.{2,}/g, ".");
function spokenRisk(a, d) {
  if (!d) return "the outlook is unavailable";
  if (!d.v) return "the site is outside the published contours";
  if (d.v === 1) return "the site is in the general thunderstorm area";
  return (
    "the severe risk is " +
    a.CAT[d.v].n.toLowerCase() +
    ", level " +
    (d.v - 1) +
    " of five"
  );
}
function hazardText(rows) {
  const hazards = rows
    .filter((r) => r[1].endsWith("%"))
    .map(
      ([name, pct]) =>
        pct +
        " for " +
        {
          Wind: "damaging wind",
          Tornado: "a tornado",
          Hail: "large hail",
          "Any severe": "severe weather",
        }[name],
    );
  if (!hazards.length)
    return rows.some((r) => r[1] === missing)
      ? "Check the latest outlook for hazard probabilities."
      : "The site lies outside the published probability contours. That does not rule out severe weather.";
  return (
    "Within 25 miles of the site, the outlook shows " +
    new Intl.ListFormat("en").format(hazards) +
    "."
  );
}
export function outlook(a, key, site, now) {
  const fc = a.S.ol[key],
    type = a.OL.find((o) => o.k === key);
  if (!fc?.features?.length || !type) return null;
  const features = fc.features.filter((f) => f.geometry);
  if (!features.length) return null;
  const date = (f, k) => time(a.pp(f, k));
  const start = date(features[0], "valid"),
    end = date(features[0], "expire");
  if (
    !Number.isFinite(start) ||
    !(end > start && end > now) ||
    features.some(
      (f) => date(f, "expire") !== end || date(f, "valid") !== start,
    )
  )
    return null;
  const v = a.atPoint(key, site.lon, site.lat)?.v;
  if (!Number.isFinite(v)) return null;
  return {
    start,
    end,
    v,
    issue: date(features[0], "issue"),
    polys:
      type.t === "cat"
        ? features
            .map((f) => ({ v: a.fval(type, f), geometry: f.geometry }))
            .filter((f) => f.v)
            .sort((x, y) => x.v - y.v)
        : [],
  };
}
export function risk(a, layer) {
  if (!layer) return missing;
  if (!layer.v) return "Outside contours";
  return (
    a.CAT[layer.v]?.n + (layer.v > 1 ? " · " + (layer.v - 1) + " of 5" : "")
  );
}
function slide(kind, section, title, rows, source, extra = {}) {
  return {
    kind,
    section,
    title,
    rows,
    source,
    seconds: 10,
    on: true,
    ...extra,
  };
}
export function makeDeck(a, id, now = Date.now()) {
  const { S, SITES, CAT, counties } = a,
    site = SITES.find((s) => s.id === id) || SITES[0];
  const days = [1, 2, 3].map((n) => outlook(a, "d" + n + "cat", site, now));
  const dayRows = days.map((d, i) => [
    "Day " + (i + 1) + (d ? "   /   " + et(d.start, "date") : ""),
    risk(a, d),
  ]);
  const focus = days.reduce(
    (best, d, i) => (d && (!days[best] || d.v > days[best].v) ? i : best),
    0,
  );
  const top = days[focus];
  const weekday = (d) =>
    new Date(d.start).toLocaleString("en-US", {
      weekday: "long",
      timeZone: "America/New_York",
    });
  const intro =
    "Here’s the three-day outlook for " +
    site.name +
    ". " +
    (top
      ? "For the period starting " +
        weekday(top) +
        ", " +
        spokenRisk(a, top) +
        "."
      : "The latest outlooks were unavailable when this briefing was prepared.");
  const summary = days
    .map(
      (d, i) =>
        (d ? weekday(d) : "Day " + (i + 1)) + ", " + spokenRisk(a, d) + ".",
    )
    .join(" ");
  const outlooks = days.map((d, i) => {
    const layers =
      i === 2
        ? [["prob", "Any severe"]]
        : [
            ["torn", "Tornado"],
            ["wind", "Wind"],
            ["hail", "Hail"],
          ];
    const rows = layers.map(([k, label]) => {
      const p = outlook(a, "d" + (i + 1) + k, site, now);
      return [
        label,
        !p || !d || p.start !== d.start || p.end !== d.end
          ? missing
          : p.v
            ? p.v + "%"
            : "Outside contours",
      ];
    });
    return slide(
      "map",
      "SPC   /   Day " + (i + 1),
      risk(a, d),
      rows,
      "NOAA SPC" +
        (Number.isFinite(d?.issue)
          ? "   •   Issued " + et(d.issue) + " ET"
          : "") +
        "   •   Probabilities within 25 miles",
      {
        day: i,
        auto: d
          ? "For the period starting " +
            weekday(d) +
            ", " +
            spokenRisk(a, d) +
            ". " +
            hazardText(rows)
          : "The day " +
            (i + 1) +
            " outlook is unavailable. Check the Storm Prediction Center for updates.",
        subtitle: d
          ? et(d.start) + " to " + et(d.end) + " ET"
          : "Check the latest SPC outlook",
      },
    );
  });
  const feed = a.feeds["NWS alerts"],
    fresh = feed?.ok && now - feed.t < 15 * 60000;
  const alerts = fresh
    ? a
        .EC()
        .filter(
          (x) => a.evOf(x).p <= 5 && Date.parse(x.properties.expires) > now,
        )
    : [];
  const alertsPage = slide(
    "list",
    "East Central Florida   /   Regional snapshot",
    fresh
      ? alerts.length + " selected NWS alerts in the region"
      : "Regional alerts unavailable",
    [
      ...alerts
        .slice(0, 2)
        .map(({ properties: p }) => [
          p.event,
          "Expires " +
            et(p.expires) +
            " ET. " +
            ((p.areaDesc || "Check NWS for the affected area.").slice(0, 120) +
              (p.areaDesc?.length > 120 ? "…" : "")),
        ]),
      [
        "Official updates",
        "Check current warnings and affected locations at weather.gov/alerts/fl.",
      ],
    ],
    "NWS   •   Tornado and severe thunderstorm watches and warnings, flash flood warnings" +
      (alerts.length > 2 ? "   •   First two shown" : "") +
      (fresh ? "   •   " + et(feed.t) + " ET" : ""),
  );
  alertsPage.unavailable = !fresh;
  if (fresh && !alerts.length)
    alertsPage.auto =
      "No tornado or severe thunderstorm watches or warnings, or flash flood warnings, appeared in this regional snapshot. Check the latest National Weather Service alerts for your location.";
  if (!fresh)
    alertsPage.auto =
      "The regional alert feed is unavailable. Check the latest National Weather Service warnings for your location.";
  const model = a.mName();
  const hours = (
    a.feeds[model]?.t && now - a.feeds[model].t > 2 * hour
      ? []
      : S.model?.[site.id]?.h || []
  )
    .filter(
      (h) => +h.t >= now && +h.t < now + 24 * hour && Number.isFinite(h.gust),
    )
    .map((h) => ({ t: +h.t, value: h.gust }));
  const peak = hours.reduce(
    (best, h) => (!best || h.value > best.value ? h : best),
    null,
  );
  const wind = slide(
    "chart",
    model + "   /   Point forecast",
    "Wind gust guidance",
    peak
      ? [
          [
            "Highest sample",
            Math.round(peak.value) + " kt at " + et(peak.t) + " ET",
          ],
          [
            "Forecast coverage",
            hours.length + " of the next 24 hourly samples",
          ],
          ["Interpretation", "Model gusts can miss local thunderstorm winds."],
        ]
      : [["Hourly gusts", missing]],
    model +
      "   •   " +
      (S.mk === "refs" ? "NOAA REFS" : "Open-Meteo") +
      "   •   Forecast gusts in knots",
    {
      bars: hours,
      unit: "kt",
      auto: peak
        ? "The highest gust in the available " +
          model +
          " guidance is " +
          Math.round(peak.value) +
          " knots at " +
          et(peak.t) +
          " Eastern time. Local thunderstorm gusts can exceed the model forecast."
        : undefined,
    },
  );
  const slides = [
    slide(
      "map",
      "Weather overview",
      "Three-day outlook",
      dayRows,
      "NOAA Storm Prediction Center   •   Categorical outlook at the selected site",
      { day: focus, subtitle: site.name, auto: intro },
    ),
    slide(
      "radar",
      "Observed   /   NEXRAD",
      "Recent radar",
      [
        ["Radar loop", "Loading observations…"],
        ["Timing", "This loop shows past conditions only."],
        ["Next check", "Review the latest radar and warnings before briefing."],
      ],
      "Iowa Environmental Mesonet   •   NEXRAD composite",
      { frames: [] },
    ),
    slide(
      "compare",
      "SPC   /   Regional outlook",
      "Severe weather across three days",
      dayRows,
      "NOAA SPC   •   Categories apply to the marked location. Outside contours does not mean zero risk.",
      { auto: summary },
    ),
    ...outlooks,
    wind,
    slide(
      "chart",
      "NWS   /   Point forecast",
      "Rainfall forecast",
      [["Rainfall", "Loading forecast…"]],
      "National Weather Service   •   Quantitative precipitation forecast",
      { unit: "in", bars: [], rain: true },
    ),
    alertsPage,
    slide(
      "list",
      "Preparedness",
      "Stay connected to warnings",
      [
        ["Enable alerts", "Check your phone’s emergency alert settings."],
        [
          "Keep a backup",
          "Keep a weather radio or another warning source nearby.",
        ],
        [
          "Know your plan",
          "Review shelter locations and local instructions before storms arrive.",
        ],
      ],
      "Preparedness   •   weather.gov/safety",
    ),
    slide(
      "list",
      "Forecaster notes",
      "Coordination plan",
      [
        ["Key message", a.notes().trim().slice(0, 160)],
        ["Next update", ""],
        ["Decision points", ""],
      ],
      "Forecaster input",
      { on: false },
    ),
  ];
  return {
    site,
    slides,
    now,
    days,
    CAT,
    counties,
    sites: SITES,
    brand: "Florida severe weather",
    bounds: [site.lon - 3.7, site.lat - 2.1, site.lon + 2.65, site.lat + 2.1],
  };
}
export function rainfall(grid, now) {
  const q = grid?.quantitativePrecipitation,
    issued = Date.parse(grid?.updateTime);
  if (
    !Number.isFinite(issued) ||
    now - issued > 24 * hour ||
    issued > now + 5 * 60000 ||
    !["wmoUnit:mm", "wmoUnit:kg_m-2"].includes(q?.uom)
  )
    return null;
  const bars = [];
  for (const part of q.values || []) {
    const [stamp, span] = String(part.validTime).split("/"),
      t = Date.parse(stamp);
    if (t < now) continue;
    if (
      !Number.isFinite(t) ||
      span !== "PT6H" ||
      !Number.isFinite(part.value) ||
      part.value < 0 ||
      t > now + 48 * hour ||
      (bars.length && t !== bars.at(-1).t + 6 * hour)
    )
      break;
    bars.push({ t, value: part.value / 25.4 });
    if (bars.length === 8) break;
  }
  if (!bars.length || bars[0].t > now + 6 * hour) return null;
  const peak = bars.reduce((p, b) => (p.value >= b.value ? p : b));
  return {
    bars,
    auto:
      "The National Weather Service forecasts " +
      bars.reduce((v, b) => v + b.value, 0).toFixed(2) +
      " inches of rain for the " +
      bars.length * 6 +
      " hours beginning " +
      et(bars[0].t) +
      " Eastern time." +
      (peak.value
        ? " The largest six-hour amount starts at " + et(peak.t) + "."
        : ""),
    rows: [
      [
        "Period total",
        bars.reduce((v, b) => v + b.value, 0).toFixed(2) +
          " inches in " +
          bars.length * 6 +
          " hours",
      ],
      [
        "Valid window",
        et(bars[0].t) + " to " + et(bars.at(-1).t + 6 * hour) + " ET",
      ],
      [
        "Highest 6-hour amount",
        peak.value.toFixed(2) +
          " inches" +
          (peak.value ? " starting " + et(peak.t) + " ET" : ""),
      ],
    ],
    source:
      "NWS   •   Updated " +
      et(issued) +
      " ET   •   Forecast rainfall in inches per six hours",
  };
}
async function request(url, signal) {
  const r = await fetch(url, { signal, cache: "no-store" });
  if (!r.ok) throw Error("Feed unavailable");
  return r;
}
export async function getRain({ site, now }, signal) {
  const point = await (
    await request(
      "https://api.weather.gov/points/" + site.lat + "," + site.lon,
      signal,
    )
  ).json();
  const url = point.properties.forecastGridData;
  if (!url.startsWith("https://api.weather.gov/gridpoints/"))
    throw Error("Invalid grid");
  return rainfall((await (await request(url, signal)).json()).properties, now);
}
export async function getRadar({ bounds, now }, signal) {
  const frames = await Promise.allSettled(
    [25, 20, 15, 10, 5, 0].map(async (m) => {
      const layer =
        "nexrad-n0q" + (m ? "-m" + String(m).padStart(2, "0") + "m" : "");
      const url =
        "https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0q.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=" +
        layer +
        "&STYLES=&FORMAT=image/png&TRANSPARENT=true&SRS=EPSG:4326&BBOX=" +
        bounds.join(",") +
        "&WIDTH=720&HEIGHT=540";
      const img = await createImageBitmap(
        await (await request(url, signal)).blob(),
      );
      return { img, label: m ? m + " MIN AGO" : "LATEST" };
    }),
  );
  const good = frames
    .filter((f) => f.status === "fulfilled")
    .map((f) => f.value);
  if (!good.length) return null;
  return {
    frames: good,
    auto: "Here are the latest radar observations. The marker shows the selected site. Check the current radar and warnings for any changes since this briefing was prepared.",
    rows: [
      [
        "Observations",
        good.length + " of 6 frames retrieved at " + et(now, "time") + " ET.",
      ],
      ["Timing", "Frame times are approximate. This is not a forecast."],
      ["Next check", "Review the latest radar and warnings before briefing."],
    ],
  };
}
