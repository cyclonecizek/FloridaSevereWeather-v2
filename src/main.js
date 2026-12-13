import { capture } from "./trends.js";
import { setupMap, observations } from "./layers.js";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./base.css";
import "./style.css";
import SITES from "../sites.json";
import counties from "./counties.json";
import { compute, KT, interp, OMV, uv } from "./met.js";
import { regional } from "./regional.js";
import { update, openPoint } from "./views.tsx";
window.L = L;
("use strict");
/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const el = (t, a = {}, h) => {
  const e = document.createElement(t);
  for (const k in a)
    k === "class" ? (e.className = a[k]) : e.setAttribute(k, a[k]);
  if (h != null) e.innerHTML = h;
  return e;
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const store = {
  get(k, d) {
    try {
      return localStorage.getItem(k) ?? d;
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {}
  },
};
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const zfmt = (d) =>
  DOW[d.getUTCDay()] + " " + String(d.getUTCHours()).padStart(2, "0") + "Z";
const etfmt = (d) =>
  d.toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    hour12: true,
  });
const feeds = {};
function feed(name, ok, msg) {
  feeds[name] = { ok, msg, t: new Date() };
  $("#health").innerHTML = Object.entries(feeds)
    .map(
      ([n, f]) =>
        "<p><b>" +
        esc(n) +
        "</b> · " +
        f.t.toISOString().slice(11, 16) +
        "Z · " +
        esc(f.msg) +
        "</p>",
    )
    .join("");
  $("#feeds").innerHTML = Object.entries(feeds)
    .map(
      ([n, f]) =>
        `<span class="${f.ok ? "ok" : "bad"}" title="${esc(f.msg || "")} · ${f.t.toISOString().slice(11, 16)}Z">${esc(n)}</span>`,
    )
    .join("");
}
async function get(url, type = "json", ms = 25000) {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers:
        type === "json"
          ? { Accept: "application/geo+json, application/json" }
          : {},
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return type === "json" ? await r.json() : await r.text();
  } finally {
    clearTimeout(t);
  }
}
const pp = (f, k) => {
  const p = f.properties || {};
  if (k in p) return p[k];
  const K = Object.keys(p).find((x) => x.toLowerCase() === k);
  return K ? p[K] : undefined;
};

/* ---------- geography ---------- */
// Approximate outline of the NWS Melbourne forecast area (lon, lat)
const FL = [
  [-81.95, 28.35],
  [-81.95, 28.96],
  [-81.65, 29.05],
  [-81.64, 29.28],
  [-81.42, 29.4],
  [-81.1, 29.43],
  [-80.85, 28.95],
  [-80.52, 28.45],
  [-80.55, 28],
  [-80.3, 27.55],
  [-80.08, 27],
  [-80.14, 26.96],
  [-80.68, 26.96],
  [-80.88, 27.15],
  [-81.2, 27.2],
  [-81.14, 27.64],
  [-81.4, 27.8],
  [-81.52, 28.14],
  [-81.66, 28.26],
  [-81.66, 28.35],
  [-81.95, 28.35],
];
const FLBOX = [-82.05, 26.9, -79.9, 29.5];
const ECC = new Set([
  "FLC127",
  "FLC069",
  "FLC117",
  "FLC095",
  "FLC097",
  "FLC009",
  "FLC061",
  "FLC093",
  "FLC111",
  "FLC085",
]);
function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0],
      yi = r[i][1],
      xj = r[j][0],
      yj = r[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      c = !c;
  }
  return c;
}
function inGeom(x, y, g) {
  if (!g) return false;
  const polys =
    g.type === "Polygon"
      ? [g.coordinates]
      : g.type === "MultiPolygon"
        ? g.coordinates
        : [];
  return polys.some(
    (p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)),
  );
}
function geomBox(g) {
  let b = [180, 90, -180, -90];
  (function w(a) {
    if (typeof a[0] === "number") {
      b = [
        Math.min(b[0], a[0]),
        Math.min(b[1], a[1]),
        Math.max(b[2], a[0]),
        Math.max(b[3], a[1]),
      ];
    } else a.forEach(w);
  })(g.coordinates);
  return b;
}
const hitsFL = (g) => {
  if (!g) return false;
  const b = geomBox(g);
  return (
    b[0] < FLBOX[2] && b[2] > FLBOX[0] && b[1] < FLBOX[3] && b[3] > FLBOX[1]
  );
};
const GRID = [];
for (let la = 26.95; la <= 29.45; la += 0.1)
  for (let lo = -82; lo <= -80; lo += 0.1)
    if (inRing(lo, la, FL)) GRID.push([lo, la]);
const touches = (g) =>
  !!g &&
  (GRID.some(([x, y]) => inGeom(x, y, g)) ||
    SITES.some((s) => inGeom(s.lon, s.lat, g)));

/* ---------- SPC outlooks ---------- */
const CAT = [
  null,
  { a: "TSTM", n: "General thunderstorms", c: "#c1e9c1" },
  { a: "MRGL", n: "Marginal", c: "#66a366" },
  { a: "SLGT", n: "Slight", c: "#ffe066" },
  { a: "ENH", n: "Enhanced", c: "#ffa366" },
  { a: "MDT", n: "Moderate", c: "#e06666" },
  { a: "HIGH", n: "High", c: "#ee99ee" },
];
const MS =
  "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/SPC_wx_outlks/MapServer/";
const SPCO = "https://www.spc.noaa.gov/products/outlook/";
const OL = [
  {
    k: "d1cat",
    day: 1,
    t: "cat",
    id: 1,
    f: "day1otlk_cat",
    n: "Day 1 categorical",
  },
  {
    k: "d1torn",
    day: 1,
    t: "torn",
    id: 3,
    f: "day1otlk_torn",
    n: "Day 1 tornado",
  },
  {
    k: "d1wind",
    day: 1,
    t: "wind",
    id: 7,
    f: "day1otlk_wind",
    n: "Day 1 wind",
  },
  {
    k: "d1hail",
    day: 1,
    t: "hail",
    id: 5,
    f: "day1otlk_hail",
    n: "Day 1 hail",
  },
  {
    k: "d2cat",
    day: 2,
    t: "cat",
    id: 9,
    f: "day2otlk_cat",
    n: "Day 2 categorical",
  },
  {
    k: "d2torn",
    day: 2,
    t: "torn",
    id: 11,
    f: "day2otlk_torn",
    n: "Day 2 tornado",
  },
  {
    k: "d2wind",
    day: 2,
    t: "wind",
    id: 15,
    f: "day2otlk_wind",
    n: "Day 2 wind",
  },
  {
    k: "d2hail",
    day: 2,
    t: "hail",
    id: 13,
    f: "day2otlk_hail",
    n: "Day 2 hail",
  },
  {
    k: "d3cat",
    day: 3,
    t: "cat",
    id: 17,
    f: "day3otlk_cat",
    n: "Day 3 categorical",
  },
  {
    k: "d3prob",
    day: 3,
    t: "prob",
    id: 19,
    f: "day3otlk_prob",
    n: "Day 3 probability",
  },
  ...[4, 5, 6, 7, 8].map((d) => ({
    k: "d" + d + "prob",
    day: d,
    t: "prob",
    id: 17 + d,
    f: "day" + d + "otlk_prob",
    n: "Day " + d + " probability",
  })),
];
const S = {
  ol: {},
  alerts: [],
  mds: [],
  lsrs: [],
  models: {},
  mk: store.get("ecfl.model", "hrrr"),
  site: store.get("ecfl.site", "XMR"),
  sum: {},
};
Object.defineProperty(S, "model", {
  get() {
    return S.models[S.mk] || null;
  },
});
function catRank(f) {
  const s = (
    (pp(f, "label") || "") +
    " " +
    (pp(f, "label2") || "")
  ).toUpperCase();
  if (/HIGH/.test(s)) return 6;
  if (/MDT|MODERATE/.test(s)) return 5;
  if (/ENH/.test(s)) return 4;
  if (/SLGT|SLIGHT/.test(s)) return 3;
  if (/MRGL|MARGINAL/.test(s)) return 2;
  if (/TSTM|THUNDER/.test(s)) return 1;
  const dn = +pp(f, "dn");
  return { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 6 }[dn] || 0;
}
function probVal(f) {
  const l = String(pp(f, "label") ?? "");
  if (/CIG|SIG/i.test(l)) return null;
  let n = parseFloat(l);
  if (isNaN(n)) n = +pp(f, "dn");
  if (isNaN(n)) return null;
  return n < 1 ? Math.round(n * 100) : n;
}
function cigVal(f) {
  const m = /CIG\s*(\d)/i.exec(String(pp(f, "label") ?? ""));
  return m ? +m[1] : /SIG/i.test(String(pp(f, "label") ?? "")) ? 1 : 0;
}
function fval(o, f) {
  return o.t === "cat" ? catRank(f) : probVal(f) || 0;
}
function atPoint(k, lon, lat) {
  const o = OL.find((x) => x.k === k),
    fc = S.ol[k];
  if (!fc) return null;
  let v = 0,
    cig = 0;
  for (const f of fc.features) {
    if (!f.geometry || !inGeom(lon, lat, f.geometry)) continue;
    v = Math.max(v, fval(o, f));
    if (o.t !== "cat") cig = Math.max(cig, cigVal(f));
  }
  return { v, cig };
}
const probColor = (p, t) => {
  const T =
    t === "torn"
      ? [
          [60, "#104e8b"],
          [45, "#912cee"],
          [30, "#ff00ff"],
          [15, "#ff5c5c"],
          [10, "#ffe066"],
          [5, "#9d7a5a"],
          [2, "#66a366"],
        ]
      : t === "prob"
        ? [
            [30, "#ffa366"],
            [15, "#ffe066"],
            [5, "#9d7a5a"],
          ]
        : [
            [60, "#912cee"],
            [45, "#ff00ff"],
            [30, "#ff5c5c"],
            [15, "#ffe066"],
            [5, "#9d7a5a"],
          ];
  for (const [v, c] of T) if (p >= v) return c;
  return null;
};
const cellColor = (o, v) =>
  o.t === "cat" ? (CAT[v] || {}).c : probColor(v, o.t);
function dayDate(n) {
  const fc = S.ol["d" + n + (n <= 3 ? "cat" : "prob")];
  let d = null;
  if (fc)
    for (const f of fc.features) {
      const raw = pp(f, "valid");
      const v = String(raw || "");
      const m = /^(\d{4})-?(\d\d)-?(\d\d)T?(\d\d)/.exec(v);
      if (typeof raw === "number" && raw > 1e11) {
        d = new Date(raw);
        break;
      }
      if (m) {
        d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4]));
        break;
      }
    }
  if (d && (isNaN(d) || Math.abs(d - Date.now()) > 10 * 864e5)) d = null;
  if (!d) {
    d = new Date();
    if (d.getUTCHours() < 12) d = new Date(d - 864e5);
    d = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n - 1, 12),
    );
  }
  return d;
}
const dayLabel = (n) => {
  const d = dayDate(n);
  return (
    DOW[d.getUTCDay()] + " " + (d.getUTCMonth() + 1) + "/" + d.getUTCDate()
  );
};
async function polygons(url) {
  const data = await get(url);
  if (
    data.features?.some((f) => {
      const e = String(pp(f, "expire") || "");
      return (
        /^\d{12}$/.test(e) &&
        Date.UTC(
          +e.slice(0, 4),
          +e.slice(4, 6) - 1,
          +e.slice(6, 8),
          +e.slice(8, 10),
          +e.slice(10),
        ) <= Date.now()
      );
    })
  )
    throw Error("Expired outlook");
  if (!Array.isArray(data.features) || data.exceededTransferLimit)
    throw Error("Incomplete geometry");
  return data;
}
let outlookGeneration = 0;
async function loadOutlooks() {
  const token = ++outlookGeneration,
    next = {};
  let ok = 0,
    src = "";
  await Promise.all(
    OL.map(async (o) => {
      delete next[o.k];
      try {
        next[o.k] = await polygons(
          MS +
            o.id +
            "/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson",
        );
        ok++;
        src = "NOAA map service";
      } catch (e) {
        delete next[o.k];
        try {
          next[o.k] = await polygons(SPCO + o.f + ".nolyr.geojson");
          ok++;
          src = "SPC GeoJSON";
        } catch (e2) {}
      }
      if (next[o.k] && !Array.isArray(next[o.k].features))
        next[o.k].features = [];
    }),
  );
  if (token !== outlookGeneration) return;
  S.ol = next;
  S.changes = capture({ store, OL, S, pp, SITES, atPoint });
  feed(
    "SPC outlooks",
    ok === OL.length,
    ok + " of " + OL.length + " layers" + (src ? " via " + src : ""),
  );
  for (const o of OL)
    S.sum[o.k] = regional(o, S.ol[o.k], SITES, fval, cigVal, atPoint);
  renderBrief();
  drawOutlookLayer();
}

/* ---------- alerts, MDs, reports ---------- */
const EV = {
  "Tornado Warning": { c: "#ff2d2d", p: 1, s: "TOR" },
  "Severe Thunderstorm Warning": { c: "#ffa500", p: 2, s: "SVR" },
  "Tornado Watch": { c: "#ffee33", p: 3, s: "TOA" },
  "Severe Thunderstorm Watch": { c: "#ff8fb3", p: 4, s: "SVA" },
  "Flash Flood Warning": { c: "#2ecc71", p: 5, s: "FFW" },
  "Special Marine Warning": { c: "#c77dff", p: 6, s: "SMW" },
  "Special Weather Statement": { c: "#9fd3e6", p: 7, s: "SPS" },
  "Marine Weather Statement": { c: "#9fd3e6", p: 8, s: "MWS" },
};
const evOf = (a) => EV[a.properties.event] || { c: "#8fa7b3", p: 20, s: "" };
const isConv = (a) => !!EV[a.properties.event];
const zoneCache = {};
const inEC = (a) => {
  const p = a.properties;
  return (
    /Melbourne/i.test(p.senderName || "") ||
    ((p.geocode && p.geocode.UGC) || []).some((u) => ECC.has(u)) ||
    touches(a.geometry)
  );
};
const EC = () => S.alerts.filter((a) => a._ec);
const shown = () =>
  S.alerts.filter(
    (a) =>
      (!$("#convOnly").checked || isConv(a)) &&
      (!$("#areaOnly").checked || a._ec),
  );
let alertGeneration = 0;
async function loadAlerts() {
  const token = ++alertGeneration;
  try {
    const j = await get("https://api.weather.gov/alerts/active?area=FL");
    if (token !== alertGeneration) return;
    if (!Array.isArray(j.features)) throw Error("Invalid alerts");
    S.alerts = j.features
      .filter(
        (a) =>
          !a.properties.expires ||
          Date.parse(a.properties.expires) > Date.now(),
      )
      .sort((a, b) => evOf(a).p - evOf(b).p);
    S.alerts.forEach((a) => (a._ec = inEC(a)));
    feed(
      "NWS alerts",
      true,
      S.alerts.length +
        " in Florida, " +
        EC().length +
        " in east central Florida",
    );
    renderAlerts();
    renderBrief();
    const need = S.alerts.filter(
      (a) => !a.geometry && /Watch/.test(a.properties.event) && isConv(a),
    );
    let urls = [
      ...new Set(need.flatMap((a) => a.properties.affectedZones || [])),
    ]
      .filter((u) => !zoneCache[u])
      .slice(0, 70);
    await Promise.all(
      urls.map(async (u) => {
        try {
          zoneCache[u] = (await get(u)).geometry || 1;
        } catch (e) {}
      }),
    );
  } catch (e) {
    if (token !== alertGeneration) return;
    S.alerts = [];
    feed("NWS alerts", false, e.message);
  }
  renderAlerts();
  renderBrief();
}
async function loadMDs() {
  try {
    const j = await get(
      "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/spc_mesoscale_discussion/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson",
    );
    S.mds = j.features.filter((f) => touches(f.geometry));
    feed(
      "Mesoscale discussions",
      true,
      (j.features || []).length +
        " national, " +
        S.mds.length +
        " over east central Florida",
    );
  } catch (e) {
    S.mds = [];
    feed("Mesoscale discussions", false, e.message);
  }
  drawMDs();
  renderBrief();
}
async function loadLSRs() {
  const f = (d) => d.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const now = new Date();
  try {
    const j = await get(
      "https://mesonet.agron.iastate.edu/geojson/lsr.geojson?states=FL&sts=" +
        f(new Date(now - 864e5)) +
        "&ets=" +
        f(now),
    );
    S.lsrs = j.features.filter((x) => {
      const st = pp(x, "st") || pp(x, "state");
      const c = x.geometry && x.geometry.coordinates;
      return (
        (!st || st === "FL") &&
        c &&
        c[0] > FLBOX[0] &&
        c[0] < FLBOX[2] &&
        c[1] > FLBOX[1] &&
        c[1] < FLBOX[3]
      );
    });
    feed("Storm reports", true, S.lsrs.length + " in 24 h");
  } catch (e) {
    S.lsrs = [];
    feed("Storm reports", false, e.message);
  }
  drawLSRs();
  renderBrief();
}
const lsrKind = (f) => {
  const t = String(pp(f, "typetext") || pp(f, "type") || "").toUpperCase();
  return /TORN|WATERSPOUT|FUNNEL/.test(t)
    ? "tor"
    : /HAIL/.test(t)
      ? "hail"
      : /WND|WIND|TSTM/.test(t)
        ? "wind"
        : /FLOOD|RAIN/.test(t)
          ? "flood"
          : "other";
};
const LSRC = {
  tor: "#ff2d2d",
  hail: "#3ddbb0",
  wind: "#4aa8ff",
  flood: "#2ecc71",
  other: "#93abb7",
};
function until(t) {
  if (!t) return "";
  const m = Math.round((new Date(t) - Date.now()) / 6e4);
  return m <= 0
    ? "expiring"
    : m < 60
      ? m + " min left"
      : Math.floor(m / 60) + " h " + (m % 60) + " min left";
}
function alertRow(a) {
  const p = a.properties,
    e = evOf(a),
    q = p.parameters || {};
  const tags = [];
  if (q.tornadoDetection) tags.push("Tornado: " + q.tornadoDetection[0]);
  if (q.maxWindGust) tags.push("Wind " + q.maxWindGust[0]);
  if (q.maxHailSize) tags.push("Hail " + q.maxHailSize[0] + '"');
  if (q.thunderstormDamageThreat)
    tags.push(q.thunderstormDamageThreat[0] + " damage threat");
  if (q.tornadoDamageThreat)
    tags.push(q.tornadoDamageThreat[0] + " tornado threat");
  return `<div class="al" style="border-color:${e.c}"><b>${esc(p.event)}</b> <span class="mute">${esc(until(p.ends || p.expires))}</span><br>${esc((p.areaDesc || "").slice(0, 160))}${tags.length ? '<br><span class="mute">' + esc(tags.join(" · ")) + "</span>" : ""}</div>`;
}
function renderAlerts() {
  const list = shown();
  $("#alertlist").innerHTML = list.length
    ? list.map(alertRow).join("")
    : !feeds["NWS alerts"]?.ok
      ? '<p class="mute">Alert feed did not load. Check <a href="https://www.weather.gov/alerts/fl" target="_blank" rel="noopener">weather.gov alerts for Florida</a>.</p>'
      : '<p class="mute">No ' +
        ($("#convOnly").checked ? "convective " : "") +
        "alerts in effect for " +
        ($("#areaOnly").checked ? "east central Florida" : "Florida") +
        ".</p>";
  drawAlerts();
}

/* ---------- brief ---------- */
let history = [];
function refreshViews() {
  update({
    history,
    fval,
    S,
    SITES,
    feeds,
    atPoint,
    cellColor,
    CAT,
    OL,
    MODELS,
    PARAMS,
    EC,
    setSite,
    setModel,
    dayLabel,
    renderOutlookTab,
    store,
    etfmt,
    zfmt,
    evOf,
    pp,
    L,
    counties,
  });
}
function renderBrief() {
  refreshViews();
  $("#briefStamp").textContent =
    "Built " +
    new Date().toLocaleString("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) +
    " ET";
  // ribbon
  $("#ribbon").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((n) => {
      const k = "d" + n + (n <= 3 ? "cat" : "prob"),
        o = OL.find((x) => x.k === k),
        s = S.sum[k];
      if (!s)
        return `<div class="day"><span class="d">Day ${n} · ${dayLabel(n)}</span><b class="mute">—</b><span class="s">No data</span></div>`;
      const c = cellColor(o, s.max);
      let big, sub;
      if (n <= 3) {
        big = s.max ? CAT[s.max].n : "No thunder";
        sub = s.max
          ? s.cover + "% of area at this level"
          : "No thunderstorm area here";
      } else {
        big = s.max ? s.max + "%" : "Below 15%";
        sub = s.max
          ? "Severe probability, " + s.cover + "% of area"
          : "No SPC severe area";
      }
      if (s.max && n <= 3 && s.max < 2) sub = "Non-severe storms possible";
      return `<div class="day ${c ? "r" : ""}" style="${c ? "background:" + c : ""}"><span class="d">Day ${n} · ${dayLabel(n)}</span><b>${big}</b><span class="s">${sub}</span></div>`;
    })
    .join("");
  // counts
  const cnt = (ev) =>
    !feeds["NWS alerts"]?.ok
      ? "—"
      : EC().filter((a) => a.properties.event === ev).length;
  const C = [
    ["Tornado warnings", cnt("Tornado Warning"), "#ff2d2d"],
    ["Severe t-storm warnings", cnt("Severe Thunderstorm Warning"), "#ffa500"],
    ["Tornado watches", cnt("Tornado Watch"), "#ffee33"],
    ["Severe t-storm watches", cnt("Severe Thunderstorm Watch"), "#ff8fb3"],
    [
      "Mesoscale discussions",
      feeds["Mesoscale discussions"]?.ok ? S.mds.length : "—",
      "#4aa8ff",
    ],
    [
      "Storm reports, 24 h",
      feeds["Storm reports"]?.ok ? S.lsrs.length : "—",
      "#3ddbb0",
    ],
  ];
  $("#counts").innerHTML = C.map(
    ([n, v, c]) =>
      `<div style="border-color:${v ? c : "var(--line)"}"><b class="${v ? "" : "mute"}">${v}</b>${n}</div>`,
  ).join("");
  const top = EC()
    .filter((a) => evOf(a).p <= 4)
    .slice(0, 5);
  $("#briefAlerts").innerHTML = !feeds["NWS alerts"]?.ok
    ? 'Alerts unconfirmed. <a href="https://www.weather.gov/alerts/fl">Check NWS</a>'
    : top.length
      ? top.map(alertRow).join("")
      : '<span class="mute">No tornado or severe thunderstorm warnings or watches in effect.</span>';
  // matrix
  const cols = [
    ["d1cat", "Day 1"],
    ["d1torn", "Tor"],
    ["d1wind", "Wind"],
    ["d1hail", "Hail"],
    ["d2cat", "Day 2"],
    ["d3cat", "Day 3"],
    ["d4prob", "Day 4"],
    ["d5prob", "Day 5"],
    ["d6prob", "Day 6"],
    ["d7prob", "Day 7"],
    ["d8prob", "Day 8"],
  ];
  $("#matrix").innerHTML =
    "<tr><th>Location</th>" +
    cols
      .map(([k, n]) => {
        const o = OL.find((x) => x.k === k);
        return `<th>${n}${o.t === "cat" || o.t === "prob" ? '<br><span class="small">' + dayLabel(o.day) + "</span>" : ""}</th>`;
      })
      .join("") +
    "</tr>" +
    SITES.map(
      (s) =>
        "<tr><td>" +
        s.name +
        "</td>" +
        cols
          .map(([k]) => {
            const o = OL.find((x) => x.k === k),
              r = atPoint(k, s.lon, s.lat);
            if (!r) return '<td class="none">·</td>';
            const c = cellColor(o, r.v);
            const txt =
              o.t === "cat"
                ? r.v
                  ? CAT[r.v].a
                  : "–"
                : r.v
                  ? r.v + "%" + (r.cig ? " CIG" + r.cig : "")
                  : "–";
            return c
              ? `<td class="cat" style="background:${c}">${txt}</td>`
              : `<td class="none">${txt}</td>`;
          })
          .join("") +
        "</tr>",
    ).join("");
  $("#matrix")
    .querySelectorAll("tr")
    .forEach((tr, i) => {
      if (!i) return;
      [...tr.cells].slice(1).forEach((cell, n) => {
        const b = document.createElement("button");
        b.textContent = cell.textContent === "·" ? "N/A" : cell.textContent;
        b.onclick = () => openPoint(SITES[i - 1], cols[n][0]);
        cell.replaceChildren(b);
      });
    });
  // peaks
  const MN = mName(),
    fx = (v, d) => (v == null || isNaN(v) ? "–" : v.toFixed(d));
  if (S.model) {
    const any = Object.values(S.model)[0],
      hrs = Math.min(72, 1 + Math.round((any.h.at(-1).t - any.h[0].t) / 36e5));
    $("#peakTitle").textContent =
      "Peak storm environment, " + MN + ", next " + hrs + " hours";
    $("#peaks").innerHTML =
      "<tr><th>Location</th><th>Peak STP</th><th>When</th><th>Max CAPE</th><th>Max 0–6 km shear</th><th>Max 0–1 km SRH</th><th>Peak SHERBS3</th><th>Max gust</th></tr>" +
      SITES.map((s) => {
        const d = S.model[s.id];
        if (!d) return "";
        const H = d.h.filter((q) => q.t - d.h[0].t < 72 * 36e5);
        const mx = (k) =>
          H.reduce(
            (a, b) => ((b[k] ?? -Infinity) > (a[k] ?? -Infinity) ? b : a),
            H[0],
          );
        const p = mx("stp");
        const hot = (v, t) =>
          v >= t ? 'style="color:var(--accent);font-weight:600"' : "";
        return `<tr><td>${s.name}</td><td ${hot(p.stp, 1)}>${fx(p.stp, 1)}</td><td>${p.stp >= 0.1 ? etfmt(p.t) + " ET" : "–"}</td><td ${hot(mx("cape").cape, 1000)}>${fx(mx("cape").cape, 0)}</td><td ${hot(mx("s6").s6, 40)}>${fx(mx("s6").s6, 0)} kt</td><td ${hot(mx("srh1").srh1, 150)}>${fx(mx("srh1").srh1, 0)}</td><td ${hot(mx("sherb").sherb, 1)}>${fx(mx("sherb").sherb, 1)}</td><td ${hot(mx("gust").gust, 35)}>${fx(mx("gust").gust, 0)} kt</td></tr>`;
      }).join("");
  } else {
    $("#peakTitle").textContent = "Peak storm environment, " + MN;
    $("#peaks").innerHTML =
      '<tr><td class="mute">' +
      (feeds[MN] && !feeds[MN].ok
        ? MN + " point data did not load. Pick another model."
        : "Loading " + MN + " point data…") +
      "</td></tr>";
  }
  $("#bluf").innerHTML = bluf()
    .map((t) => "<li>" + esc(t) + "</li>")
    .join("");
}
function bluf() {
  const out = [];
  if (!feeds["NWS alerts"]?.ok)
    out.push("Alert status unknown. Check NWS Florida alerts.");
  const tor = EC().filter((a) => a.properties.event === "Tornado Warning"),
    svr = EC().filter(
      (a) => a.properties.event === "Severe Thunderstorm Warning",
    ),
    wat = EC().filter((a) =>
      /Tornado Watch|Severe Thunderstorm Watch/.test(a.properties.event),
    );
  if (tor.length || svr.length)
    out.push(
      "Right now: " +
        [
          tor.length &&
            tor.length + " tornado warning" + (tor.length > 1 ? "s" : ""),
          svr.length &&
            svr.length +
              " severe thunderstorm warning" +
              (svr.length > 1 ? "s" : ""),
        ]
          .filter(Boolean)
          .join(" and ") +
        " in effect in east central Florida.",
    );
  if (wat.length)
    out.push(
      wat.length +
        " convective watch" +
        (wat.length > 1 ? "es" : "") +
        " in effect (" +
        [...new Set(wat.map((a) => a.properties.event))].join(", ") +
        ").",
    );
  if (S.mds.length)
    out.push(
      S.mds.length +
        " SPC mesoscale discussion" +
        (S.mds.length > 1 ? "s" : "") +
        " over east central Florida.",
    );
  if (!Object.values(S.sum).some(Boolean)) {
    out.push("SPC outlook data has not loaded yet.");
    return out;
  }
  for (const n of [1, 2, 3]) {
    const s = S.sum["d" + n + "cat"];
    if (!s) continue;
    const nm = ["Today", "Tomorrow", "Day 3"][n - 1] + " (" + dayLabel(n) + ")";
    if (s.max >= 2) {
      let t =
        nm +
        ": " +
        CAT[s.max].n +
        " risk (" +
        (s.max - 1) +
        " of 5) over about " +
        s.cover +
        "% of east central Florida" +
        (s.at.length ? ", including " + s.at.slice(0, 4).join(", ") : "") +
        ".";
      if (n < 3) {
        const hz = ["torn", "wind", "hail"]
          .map((h) => {
            const x = S.sum["d" + n + h];
            return x && x.max
              ? { torn: "tornado", wind: "damaging wind", hail: "large hail" }[
                  h
                ] +
                  " " +
                  x.max +
                  "%" +
                  (x.cig ? " (intensity level " + x.cig + ")" : "")
              : null;
          })
          .filter(Boolean);
        if (hz.length)
          t += " Peak hazard probabilities: " + hz.join(", ") + ".";
      }
      out.push(t);
    } else
      out.push(
        nm +
          ": " +
          (s.max === 1
            ? "general thunderstorms only; no organized severe risk."
            : "no thunderstorm risk outlined."),
      );
  }
  const ext = [4, 5, 6, 7, 8].filter(
    (n) => S.sum["d" + n + "prob"] && S.sum["d" + n + "prob"].max,
  );
  out.push(
    ![4, 5, 6, 7, 8].every((n) => S.sum["d" + n + "prob"])
      ? "Extended outlook incomplete."
      : ext.length
        ? "Extended: SPC outlines severe potential on " +
          ext
            .map(
              (n) =>
                "Day " +
                n +
                " (" +
                dayLabel(n) +
                ", " +
                S.sum["d" + n + "prob"].max +
                "%)",
            )
            .join(", ") +
          "."
        : "Extended (days 4–8): no SPC severe areas over east central Florida.",
  );
  if (S.model) {
    let best = null;
    for (const s of SITES) {
      const d = S.model[s.id];
      if (!d) continue;
      for (const h of d.h.filter((q) => q.t - d.h[0].t < 72 * 36e5))
        if (h.stp != null && (!best || h.stp > best.h.stp)) best = { s, h };
    }
    if (best && best.h.stp >= 0.5)
      out.push(
        mName() +
          " environment peaks near " +
          best.s.name +
          " around " +
          etfmt(best.h.t) +
          " ET (STP " +
          best.h.stp.toFixed(1) +
          ", CAPE " +
          Math.round(best.h.cape) +
          " J/kg, 0–6 km shear " +
          Math.round(best.h.s6) +
          " kt).",
      );
  }
  return out;
}

/* ---------- images ---------- */
const hourBust = () => Math.floor(Date.now() / 9e5);
const LEG = {
  cat: CAT.slice(1).map((c) => [
    c.c,
    c.n === "General thunderstorms" ? "Thunderstorms" : c.n,
  ]),
  torn: [
    ["#66a366", "2%"],
    ["#9d7a5a", "5%"],
    ["#ffe066", "10%"],
    ["#ff5c5c", "15%"],
    ["#ff00ff", "30%"],
    ["#912cee", "45%"],
    ["#104e8b", "60%"],
  ],
  wind: [
    ["#9d7a5a", "5%"],
    ["#ffe066", "15%"],
    ["#ff5c5c", "30%"],
    ["#ff00ff", "45%"],
    ["#912cee", "60%"],
  ],
  prob3: [
    ["#9d7a5a", "5%"],
    ["#ffe066", "15%"],
    ["#ff5c5c", "30%"],
    ["#ff00ff", "45%"],
  ],
  d48: [
    ["#ffe066", "15%"],
    ["#ffa366", "30%"],
  ],
};
LEG.hail = LEG.wind;
const legend = (k) => {
  const d = el(
    "div",
    { class: "leg", "aria-label": "Legend" },
    LEG[k]
      .map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`)
      .join("") +
      (k === "cat" || k === "d48"
        ? ""
        : '<span><i class="h"></i>Hatched: conditional intensity</span>'),
  );
  return d;
};
function shot(title, urls, href, o = {}) {
  const f = el("figure", {
    class: "shot" + (o.zoom ? " z" : "") + (o.wide ? " wide" : ""),
  });
  const im = el("div", { class: "im" });
  const img = el("img", { alt: title, loading: "lazy" });
  let i = 0;
  const next = () => {
    if (i >= urls.length) {
      im.innerHTML =
        '<div class="fail">' +
        esc(title) +
        ' did not load.<br><a href="' +
        href +
        '" target="_blank" rel="noopener">Open it at the source</a></div>';
      return;
    }
    const u = urls[i++];
    img.src =
      u + (o.nobust ? "" : (u.includes("?") ? "&" : "?") + "t=" + hourBust());
  };
  img.onerror = next;
  im.onclick = () => {
    if (img.naturalWidth) {
      $("#lightbox img").src = img.src;
      $("#lightbox").classList.add("on");
    }
  };
  im.append(img);
  f.append(im);
  if (o.leg) f.append(legend(o.leg));
  f.append(
    el(
      "figcaption",
      {},
      `<span>${esc(title)}</span><a href="${href}" target="_blank" rel="noopener">Source</a>`,
    ),
  );
  next();
  return f;
}
const fill = (sel, arr) => {
  const e = $(sel);
  e.innerHTML = "";
  arr.forEach((x) => e.append(x));
};
const SPCP = "https://www.spc.noaa.gov/products/outlook/",
  SPCH = "https://www.spc.noaa.gov/products/outlook/";
const spcImg = (n) => [SPCP + n + ".png", SPCP + n + ".gif"];
const d48 = (n) => [
  SPCP + "day" + n + "prob.png",
  SPCP + "day" + n + "prob.gif",
  "https://www.spc.noaa.gov/products/exper/day4-8/day" + n + "prob.gif",
];
const CSU = "https://schumacher.atmos.colostate.edu/hilla/csu_mlp/",
  CSUH = CSU + "csu_severe.php";
const CIPS = "https://www.eas.slu.edu/CIPS/SVRprob/",
  CIPSH = CIPS + "SVRprob.php";
const NCAR = "https://www2.mmm.ucar.edu/projects/ncar_ensemble/ainwp/";
function ncarUrls(models) {
  const u = [];
  for (const back of [0, 1]) {
    const d = new Date(Date.now() - back * 864e5 - 6 * 36e5);
    const s = d.toISOString().slice(0, 10).replace(/-/g, "") + "00";
    for (const m of models)
      u.push(NCAR + "img/predictions_grid_" + m + "_mean_any_" + s + ".png");
  }
  return u;
}
function renderOutlookTab(day) {
  $$("#olDays button").forEach((b) =>
    b.classList.toggle("on", +b.dataset.d === day),
  );
  const h = SPCH + "day" + day + "otlk.html";
  const a =
    day <= 2
      ? [
          ["Categorical", "day" + day + "otlk", "cat"],
          ["Tornado", "day" + day + "probotlk_torn", "torn"],
          ["Wind", "day" + day + "probotlk_wind", "wind"],
          ["Hail", "day" + day + "probotlk_hail", "hail"],
        ]
      : [
          ["Categorical", "day3otlk", "cat"],
          ["Probability", "day3prob", "prob3"],
        ];
  fill(
    "#olShots",
    a.map(([t, n, l]) =>
      shot(
        "Day " + day + " " + t.toLowerCase() + " · " + dayLabel(day),
        spcImg(n),
        h,
        { zoom: 1, leg: l },
      ),
    ),
  );
}
function renderCompare(day) {
  $$("#cmpDays button").forEach((b) =>
    b.classList.toggle("on", +b.dataset.d === day),
  );
  const F = "F" + String(day * 24).padStart(3, "0");
  const a = [];
  if (day <= 2) {
    a.push(
      shot(
        "SPC day " + day + " categorical",
        spcImg("day" + day + "otlk"),
        SPCH,
        { zoom: 1, leg: "cat" },
      ),
      shot(
        "CSU-MLP day " + day + " (tornado, hail, wind)",
        [CSU + "latest/day" + day + "_3panel_latest.png"],
        CSUH,
        { wide: 1 },
      ),
      ...["TORN", "WIND", "HAIL"].map((h) =>
        shot(
          "CIPS analog " + h.toLowerCase() + " day " + day,
          [CIPS + "current/" + F + "/Blend_fill_" + h + ".png"],
          CIPSH,
        ),
      ),
    );
  } else
    a.push(
      shot("SPC day " + day, day === 3 ? spcImg("day3prob") : d48(day), SPCH, {
        zoom: 1,
        leg: day === 3 ? "prob3" : "d48",
      }),
      shot(
        "CSU-MLP day " + day + " severe",
        [CSU + "latest/day" + day + "_nospc_latest.png"],
        CSUH,
      ),
      shot(
        "CIPS analog day " + day + " severe",
        [CIPS + "current/" + F + "/Blend_fill_ALL.png"],
        CIPSH,
      ),
    );
  fill("#cmpShots", a);
}
const card = (t, d, href, l) =>
  el(
    "div",
    { class: "card" },
    `<h3>${t}</h3><p>${d}</p><a href="${href}" target="_blank" rel="noopener">${l || "Open viewer"}</a>`,
  );
function renderStatic() {
  fill(
    "#briefShots",
    [1, 2, 3]
      .map((n) =>
        shot(
          "Day " + n + " categorical · " + dayLabel(n),
          spcImg("day" + n + "otlk"),
          SPCH,
          { zoom: 1, leg: "cat" },
        ),
      )
      .concat([
        shot(
          "Days 4–8",
          [
            SPCP + "day48prob.gif",
            "https://www.spc.noaa.gov/products/exper/day4-8/day48prob.gif",
          ],
          SPCH,
          { wide: 1 },
        ),
      ]),
  );
  fill(
    "#ol48",
    [4, 5, 6, 7, 8].map((n) =>
      shot("Day " + n + " · " + dayLabel(n), d48(n), SPCH, {
        zoom: 1,
        leg: "d48",
      }),
    ),
  );
  fill("#mlShort", [
    card(
      "Nadocast",
      "Gradient-boosted trees on HREF, SREF, HRRR and RAP output. Calibrated day-1 and day-2 tornado, wind and hail probabilities, updated several times a day.",
      "http://nadocast.com",
    ),
    card(
      "NCAR HRRR neural network",
      "Neural-network hazard probabilities from the 00 and 12 UTC HRRR out to 48 hours, in 4-hour windows with peak-timing views.",
      "https://www2.mmm.ucar.edu/projects/ncar_ensemble/camviewer/",
    ),
    card(
      "SPC HREF calibrated guidance",
      "SPC ensemble viewer: calibrated tornado, hail and wind probabilities, updraft-helicity probabilities and 4-hour timing guidance.",
      "https://www.spc.noaa.gov/exper/href/",
    ),
    card(
      "NSSL Warn-on-Forecast",
      "Rapidly updating 3-km ensemble for the watch-to-warning window, with machine-learning severe probabilities. Runs only on days and domains NSSL selects.",
      "https://cbwofs.nssl.noaa.gov/",
    ),
    card(
      "ProbSevere and LightningCast",
      "CIMSS storm-by-storm probabilities of tornado, wind and hail in the next hour, plus satellite-based lightning onset.",
      "https://cimss.ssec.wisc.edu/severe_conv/",
    ),
    card(
      "MRMS hail and rotation tracks",
      "NSSL product viewer for MRMS maximum hail size (MESH), rotation tracks and other storm-scale products not available as map tiles here.",
      "https://mrms.nssl.noaa.gov/qvs/product_viewer/",
    ),
    card(
      "SPC mesoanalysis, Southeast",
      "Hourly objective analysis of instability, shear and composite parameters for the Southeast sector.",
      "https://www.spc.noaa.gov/exper/mesoanalysis/new/viewsector.php?sector=18",
    ),
  ]);
  fill("#mlShortShots", [
    shot(
      "CSU-MLP day 1 (tornado, hail, wind)",
      [CSU + "latest/day1_3panel_latest.png"],
      CSUH,
      { wide: 1 },
    ),
    shot(
      "CSU-MLP day 2 (tornado, hail, wind)",
      [CSU + "latest/day2_3panel_latest.png"],
      CSUH,
      { wide: 1 },
    ),
  ]);
  fill("#mlMedShots", [
    shot(
      "NCAR AI-NWP severe probability, days 1–8: WeatherNext 2 ensemble mean",
      ncarUrls(["wxnext2", "wxnext", "weathernext2", "weathernext"]),
      NCAR,
      { wide: 1 },
    ),
    shot(
      "NCAR AI-NWP severe probability, days 1–8: Pangu-Weather ensemble",
      ncarUrls(["pangu"]),
      NCAR,
      { wide: 1 },
    ),
    shot(
      "NCAR AI-NWP severe probability, days 1–8: FengWu ensemble",
      ncarUrls(["fengwu"]),
      NCAR,
      { wide: 1 },
    ),
  ]);
  fill("#mlMed", [
    card(
      "NCAR AI-NWP convective hazards",
      "Transformer post-processing of Pangu-Weather, FengWu and Google WeatherNext 2 ensembles; also shows the GEFS random-forest and neural-network versions side by side.",
      NCAR,
    ),
    card(
      "CSU-MLP",
      "Random forests trained on GEFS reforecasts; tornado, hail and wind for days 1–3 and any-severe for days 4–8. Used operationally at SPC.",
      CSUH,
    ),
    card(
      "CIPS analog guidance",
      "Severe probabilities from the historical analogs that best match the GEFS pattern, days 1–8.",
      CIPSH,
    ),
  ]);
  const ym = new Date().toISOString().slice(0, 7).replace("-", "");
  fill("#mlLongShots", [
    shot(
      "CPC day 8–14 hazards outlook",
      [
        "https://www.cpc.ncep.noaa.gov/products/predictions/threats/hazards_d8_14_contours.png",
      ],
      "https://www.cpc.ncep.noaa.gov/products/predictions/threats/threats.php",
      { wide: 1 },
    ),
  ]);
  fill("#mlLong", [
    card(
      "CPC GEFS subseasonal severe guidance",
      "Supercell composite parameter from the 35-day GEFS for days 8–10 and weeks 2–3.",
      "https://ftp.cpc.ncep.noaa.gov/hwang/sss/web_" + ym + ".html",
      "Open this month",
    ),
    card(
      "NIU hazardous weather dashboard",
      'Ensemble-mean daily SCP, STP and SHIP "chiclet" charts with statewide statistics for weeks 1–4.',
      "https://svrimg.niu.edu/heatmap/dash.html",
    ),
    card(
      "NIU extended-range SCP",
      "CFS-based supercell composite parameter forecasts out several weeks.",
      "https://atlas.niu.edu/forecast/scp/",
    ),
  ]);
  $("#afds").innerHTML =
    "Local office discussions: " +
    [
      ["MLB", "Melbourne"],
      ["JAX", "Jacksonville"],
      ["TBW", "Tampa Bay"],
      ["MFL", "Miami"],
    ]
      .map(
        ([o, n]) =>
          `<a href="https://forecast.weather.gov/product.php?site=${o}&issuedby=${o}&product=AFD" target="_blank" rel="noopener">${n}</a>`,
      )
      .join(" · ");
  const R = ["KMLB", "KJAX", "KTBW", "KAMX"],
    RN = {
      KEVX: "Eglin",
      KTLH: "Tallahassee",
      KJAX: "Jacksonville",
      KMLB: "Melbourne",
      KTBW: "Tampa Bay",
      KAMX: "Miami",
      KBYX: "Key West",
    };
  const showR = (r) => {
    store.set("ecfl.radar", r);
    $$("#radarChips button").forEach((b) =>
      b.classList.toggle("on", b.dataset.r === r),
    );
    fill("#radarShots", [
      shot(
        RN[r] + " (" + r + ") reflectivity loop",
        ["https://radar.weather.gov/ridge/standard/" + r + "_loop.gif"],
        "https://radar.weather.gov/station/" + r + "/standard",
        { wide: 1 },
      ),
    ]);
  };
  R.forEach((r) => {
    const b = el("button", { "data-r": r }, RN[r]);
    b.onclick = () => showR(r);
    $("#radarChips").append(b);
  });
  $("#radarShots").dataset.show = store.get("ecfl.radar", "KMLB");
  window.showRadar = () => showR($("#radarShots").dataset.show);
  $("#srcTable").innerHTML =
    "<tr><th>Feed</th><th>Provider</th><th>Refresh</th></tr>" +
    [
      [
        "SPC outlook polygons, mesoscale discussions",
        "NOAA/NWS map services (SPC GeoJSON as backup)",
        "15 min / 2 min",
      ],
      ["Warnings, watches, statements", "api.weather.gov", "2 min"],
      ["MRMS reflectivity", "NOAA/NCEP GeoServer", "2–5 min"],
      [
        "Storm reports, MRMS rainfall and NEXRAD tiles, SPC text",
        "Iowa Environmental Mesonet",
        "2–5 min",
      ],
      [
        "Model point data and GEFS ensemble",
        "Open-Meteo (HRRR, RRFS, GFS, ECMWF, ICON, GEFS)",
        "60 min",
      ],
      [
        "REFS members",
        "NOAA GRIB files, decoded by this repo's Update REFS action into data/refs.json",
        "4 runs a day",
      ],
      [
        "Outlook and guidance graphics",
        "SPC, CPC, CSU, Saint Louis University CIPS, NSF NCAR",
        "15 min",
      ],
    ]
      .map(
        (r) =>
          "<tr>" +
          r.map((c) => '<td style="text-align:left">' + c + "</td>").join("") +
          "</tr>",
      )
      .join("");
}
async function loadDisc() {
  const P = [
    ["SWODY1", "Day 1 outlook"],
    ["SWODY2", "Day 2 outlook"],
    ["SWODY3", "Day 3 outlook"],
    ["SWOD48", "Days 4–8 outlook"],
  ];
  let ok = 0;
  $("#disc").innerHTML = "";
  for (const [pil, n] of P) {
    const d = el(
      "details",
      {},
      `<summary>${n}</summary><pre class="txt">Loading…</pre>`,
    );
    $("#disc").append(d);
    get(
      "https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?pil=" +
        pil +
        "&fmt=text&limit=1",
      "text",
    )
      .then((t) => {
        d.querySelector("pre").textContent = t
          .replace(/\u0001|\u0003/g, "")
          .trim();
        feed("SPC text", true, ++ok + " of 4");
      })
      .catch((e) => {
        d.querySelector("pre").innerHTML =
          'Text did not load. <a href="' +
          SPCH +
          '" target="_blank" rel="noopener">Read it at spc.noaa.gov</a>';
        if (!ok) feed("SPC text", false, e.message);
      });
  }
}

/* ---------- map ---------- */
let map,
  LY = {},
  radar = [],
  rIdx = 0,
  rTimer = null,
  prod = "mrms_bref",
  rTok = 0;
const GEO = "https://opengeo.ncep.noaa.gov/geoserver/conus/";
const PRODS = {
  tops: {
    n: "Echo tops · 18 dBZ",
    wms: GEO + "conus_neet_v18/ows",
    layer: "conus_neet_v18",
    note: "NOAA radar echo tops",
  },
  ...Object.fromEntries(
    [
      ["visible", "visible"],
      ["longwave", "infrared"],
      ["water_vapor", "water vapor"],
    ].map(([band, name]) => [
      band,
      {
        n: "GOES " + name,
        wms:
          "https://nowcoast.noaa.gov/geoserver/satellite/goes_" +
          band +
          "_imagery/ows",
        layer: "goes_" + band + "_imagery",
        note: "NOAA nowCOAST · " + name,
      },
    ]),
  ),
  mrms_bref: {
    n: "MRMS base reflectivity",
    wms: GEO + "conus_bref_qcd/ows",
    layer: "conus_bref_qcd",
    note: "MRMS quality-controlled base reflectivity from the NOAA/NCEP GeoServer",
  },
  mrms_cref: {
    n: "MRMS composite reflectivity",
    wms: GEO + "conus_cref_qcd/ows",
    layer: "conus_cref_qcd",
    note: "MRMS quality-controlled composite reflectivity from the NOAA/NCEP GeoServer",
  },
  mrms_qpe: {
    n: "MRMS 1-hour rainfall",
    xyz: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/q2-n1p-900913/{z}/{x}/{y}.png",
    note: "MRMS 1-hour rainfall estimate via Iowa Environmental Mesonet",
  },
  nexrad: {
    n: "NEXRAD composite",
    note: "NEXRAD composite via Iowa Environmental Mesonet, last 50 minutes",
  },
};
const IEMT =
  "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913";
// Browser basemap key. Only use public CARTO basemap keys here.
const CARTO_BASEMAP_KEY = "cb1_4mcb_1_ac7cc0264756a5776d9ea703";
const carto = (style) => [
  `https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_BASEMAP_KEY)}`,
  "© OpenStreetMap contributors © CARTO",
];
const BASES = {
  dark: carto("dark_all"),
  light: carto("light_all"),
  voyager: carto("rastertiles/voyager"),
  osm: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png", "© OpenStreetMap"],
};
function initMap() {
  if (map) return;
  if (!window.L) {
    feed("Map library", false, "Leaflet did not load");
    $("#map").innerHTML =
      '<p style="padding:20px">The map library (vendor/leaflet) did not load. Check that the vendor folder was uploaded.</p>';
    return;
  }
  map = L.map("map", { zoomSnap: 0.25 }).fitBounds([
    [26.85, -82.3],
    [29.55, -79.9],
  ]);
  const setBase = (k, persist = true) => {
    if (!BASES[k]) k = "dark";
    if (LY.base) map.removeLayer(LY.base);
    let bad = 0;
    LY.base = L.tileLayer(BASES[k][0], {
      attribution: BASES[k][1],
      maxZoom: 12,
    })
      .on("tileload", (event) => {
        if (event.target === LY.base) bad = 0;
      })
      .on("tileerror", (event) => {
        if (event.target === LY.base && ++bad === 4 && k !== "osm") {
          feed("CARTO basemap", false, "tiles refused; using OpenStreetMap");
          $("#lBase").value = "osm";
          setBase("osm", false);
        }
      })
      .addTo(map)
      .bringToBack();
    if (persist) store.set("fl.base", k);
  };
  $("#lBase").value = store.get("fl.base", "dark");
  setBase($("#lBase").value);
  $("#lBase").onchange = (e) => setBase(e.target.value);
  map.createPane("ol").style.zIndex = 350;
  map.createPane("rad").style.zIndex = 360;
  for (const k of ["outlook", "md", "alerts", "lsr", "sites"])
    LY[k] = L.layerGroup().addTo(map);
  L.polygon(
    FL.map(([x, y]) => [y, x]),
    {
      color: "#fff",
      weight: 1.2,
      dashArray: "3 6",
      fill: false,
      interactive: false,
    },
  ).addTo(map);
  $("#lProd").innerHTML = Object.entries(PRODS)
    .map(([k, p]) => `<option value="${k}">${p.n}</option>`)
    .join("");
  $("#lProd").value = PRODS[store.get("ecfl.prod", "")]
    ? store.get("ecfl.prod")
    : "mrms_bref";
  $("#lProd").onchange = (e) => setProd(e.target.value);
  setProd($("#lProd").value);
  SITES.forEach((s) =>
    L.circleMarker([s.lat, s.lon], {
      radius: 4,
      color: "#fff",
      weight: 1.5,
      fillColor: "#10202b",
      fillOpacity: 1,
    })
      .bindTooltip(s.name)
      .on("click", () => {
        if (!$("#measure").checked) {
          setSite(s.id);
          location.hash = "environment";
        }
      })
      .addTo(LY.sites),
  );
  setupMap(map, L, $, store, counties, refreshRadar);
  observations(map, L, $, get, feed, esc);
  const tog = (id, k) =>
    ($(id).onchange = (e) =>
      e.target.checked ? map.addLayer(LY[k]) : map.removeLayer(LY[k]));
  tog("#lWarn", "alerts");
  tog("#lMD", "md");
  tog("#lLSR", "lsr");
  tog("#lSites", "sites");
  $("#lRadar").onchange = (e) =>
    radar.forEach(
      (f, i) =>
        f.layer &&
        f.layer.setOpacity(
          e.target.checked && i === rIdx ? Number($("#opacity").value) : 0,
        ),
    );
  $("#lOutlook").innerHTML =
    '<option value="">None</option>' +
    OL.map((o) => `<option value="${o.k}">${o.n}</option>`).join("");
  $("#lOutlook").value = "d1cat";
  $("#lOutlook").onchange = drawOutlookLayer;
  $("#bPlay").onclick = () => {
    if (rTimer) stopLoop();
    else if (radar.length > 1) {
      $("#bPlay").textContent = "Stop loop";
      rTimer = setInterval(() => showFrame((rIdx + 1) % radar.length), 600);
    }
  };
  drawOutlookLayer();
  drawAlerts();
  drawMDs();
  drawLSRs();
}
function stopLoop() {
  if (rTimer) {
    clearInterval(rTimer);
    rTimer = null;
  }
  $("#bPlay").textContent = "Play radar loop";
  if (radar.length) showFrame(radar.length - 1);
}
async function mrmsTimes(P) {
  const x = await get(
    P.wms + "?service=WMS&version=1.3.0&request=GetCapabilities",
    "text",
    15000,
  );
  const m = /<Dimension[^>]*name="time"[^>]*>([^<]+)</i.exec(x);
  if (!m) return [];
  const v = m[1].trim();
  if (v.includes("/")) {
    const [a, b, per] = v.split(",").pop().split("/");
    const step = +(/PT(\d+)M/.exec(per || "") || [0, 2])[1] * 6e4,
      end = +new Date(b);
    return [...Array(10)].map((_, i) =>
      new Date(end - (9 - i) * step).toISOString(),
    );
  }
  return v
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}
async function setProd(k) {
  if (!map) return;
  if (!PRODS[k]) k = "mrms_bref";
  prod = k;
  store.set("ecfl.prod", k);
  if (rTimer) {
    clearInterval(rTimer);
    rTimer = null;
    $("#bPlay").textContent = "Play radar loop";
  }
  feed("Imagery", true, "Requested " + PRODS[k].n);
  const clear = () => {
    radar.forEach((f) => f.layer && map.removeLayer(f.layer));
    radar = [];
  };
  clear();
  const P = PRODS[k],
    tok = ++rTok,
    bust = Math.floor(Date.now() / 12e4),
    o = { opacity: 0, pane: "rad", maxZoom: 12 };
  let lost = false;
  if (k === "nexrad")
    radar = Array.from(
      { length: +$("#frames").value },
      (_, i) => 5 * (+$("#frames").value - 1 - i),
    ).map((m) => ({
      label:
        new Date(Math.floor(Date.now() / 3e5) * 3e5 - m * 6e4)
          .toISOString()
          .slice(11, 16) + "Z",
      mk: () =>
        L.tileLayer(
          IEMT +
            (m ? "-m" + String(m).padStart(2, "0") + "m" : "") +
            "/{z}/{x}/{y}.png?t=" +
            bust,
          o,
        ),
    }));
  else if (P.xyz)
    radar = [
      { label: "latest", mk: () => L.tileLayer(P.xyz + "?t=" + bust, o) },
    ];
  else {
    const wl = (t) => () =>
      L.tileLayer.wms(
        P.wms,
        Object.assign(
          {
            layers: P.layer,
            format: "image/png",
            transparent: true,
            version: "1.3.0",
            _t: bust,
          },
          o,
          t ? { time: t } : {},
        ),
      );
    radar = [{ label: "latest", mk: wl(null) }];
    showFrame(0);
    let times = [];
    try {
      times = await mrmsTimes(P);
    } catch (e) {}
    if (tok !== rTok) return;
    if (times.length > 1) {
      clear();
      radar = times
        .slice(-Number($("#frames").value))
        .map((t) => ({ label: t.slice(11, 16) + "Z", mk: wl(t) }));
    } else lost = true;
  }
  showFrame(radar.length - 1);
  $("#bPlay").disabled = radar.length < 2;
  $("#radarNote").textContent =
    P.note +
    (lost
      ? ". Frame times did not load, so only the latest image is shown; NEXRAD composite still loops."
      : radar.length < 2
        ? ". Latest image only."
        : "");
}
function showFrame(i) {
  const f = radar[i];
  if (!f) return;
  if (!f.layer)
    f.layer = f
      .mk()
      .on("tileerror", () => {
        if (radar.includes(f))
          feed("Imagery", false, "Some tiles failed to load");
      })
      .addTo(map);
  radar.forEach(
    (g, j) =>
      g.layer &&
      g.layer.setOpacity(
        j === i && $("#lRadar").checked ? Number($("#opacity").value) : 0,
      ),
  );
  rIdx = i;
  $("#radarStamp").textContent =
    f.label +
    (i === radar.length - 1 && f.label !== "latest" ? " (latest)" : "");
}
function refreshRadar() {
  if (map) {
    const resume = !!rTimer;
    setProd(prod).then(() => {
      if (resume && !rTimer && radar.length > 1) $("#bPlay").click();
    });
  }
}
function drawOutlookLayer() {
  if (!map) return;
  LY.outlook.clearLayers();
  const k = $("#lOutlook").value,
    o = OL.find((x) => x.k === k),
    fc = S.ol[k];
  if (!o || !fc) return;
  const fs = fc.features
    .filter((f) => f.geometry)
    .sort((a, b) => fval(o, a) - fval(o, b));
  L.geoJSON(
    { type: "FeatureCollection", features: fs },
    {
      pane: "ol",
      style: (f) => {
        const v = fval(o, f),
          cig = o.t !== "cat" && cigVal(f);
        const c = cig ? "#111" : cellColor(o, v) || pp(f, "fill") || "#888";
        return cig
          ? { color: "#fff", weight: 2, dashArray: "5 5", fillOpacity: 0 }
          : { color: c, weight: 1.5, fillColor: c, fillOpacity: 0.38 };
      },
      onEachFeature: (f, l) =>
        l.bindTooltip(o.n + ": " + (pp(f, "label2") || pp(f, "label") || ""), {
          sticky: true,
        }),
    },
  ).addTo(LY.outlook);
}
function drawAlerts() {
  if (!map) return;
  LY.alerts.clearLayers();
  const list = shown().slice().reverse();
  for (const a of list) {
    const e = evOf(a);
    const w = /Watch/.test(a.properties.event);
    let gs = a.geometry
      ? [a.geometry]
      : w
        ? (a.properties.affectedZones || [])
            .map((u) => zoneCache[u])
            .filter((g) => g && g !== 1)
        : [];
    for (const g of gs)
      L.geoJSON(g, {
        style: {
          color: e.c,
          weight: w ? 1.5 : 3,
          fillColor: e.c,
          fillOpacity: w ? 0.12 : 0.25,
        },
      })
        .bindPopup(
          "<b>" +
            esc(a.properties.event) +
            "</b><br>" +
            esc(a.properties.headline || "") +
            "<br>" +
            esc((a.properties.areaDesc || "").slice(0, 200)),
        )
        .addTo(LY.alerts);
  }
}
function drawMDs() {
  if (!map) return;
  LY.md.clearLayers();
  for (const f of S.mds) {
    const nm = String(pp(f, "name") || "Mesoscale discussion");
    const num = (/(\d{1,4})/.exec(nm) || [])[1];
    L.geoJSON(f, {
      style: {
        color: "#4aa8ff",
        weight: 2.5,
        dashArray: "7 5",
        fillOpacity: 0.06,
      },
    })
      .bindPopup(
        "<b>" +
          esc(nm) +
          "</b>" +
          (num
            ? '<br><a target="_blank" rel="noopener" href="https://www.spc.noaa.gov/products/md/md' +
              num.padStart(4, "0") +
              '.html">Read discussion</a>'
            : ""),
      )
      .addTo(LY.md);
  }
}
function drawLSRs() {
  if (!map) return;
  LY.lsr.clearLayers();
  for (const f of S.lsrs) {
    const c = f.geometry && f.geometry.coordinates;
    if (!c) continue;
    const k = lsrKind(f);
    L.circleMarker([c[1], c[0]], {
      radius: 6,
      color: "#10202b",
      weight: 1.5,
      fillColor: LSRC[k],
      fillOpacity: 1,
    })
      .bindPopup(
        "<b>" +
          esc(pp(f, "typetext") || pp(f, "type") || "Report") +
          "</b> " +
          esc(pp(f, "magnitude") || "") +
          " " +
          esc(pp(f, "unit") || "") +
          "<br>" +
          esc(pp(f, "city") || "") +
          ", " +
          esc(pp(f, "county") || "") +
          "<br>" +
          esc(pp(f, "valid") || "") +
          "<br>" +
          esc(pp(f, "remark") || ""),
      )
      .addTo(LY.lsr);
  }
}

const PARAMS = {
  stp: { n: "Significant tornado parameter (fixed layer)", max: 3, d: 1 },
  scp: { n: "Supercell composite", max: 8, d: 1 },
  sherb: { n: "SHERBS3 (high shear, low CAPE)", max: 2, d: 1 },
  cape: { n: "Model CAPE (J/kg)", max: 3000, d: 0 },
  ehi: { n: "0–1 km EHI", max: 3, d: 1 },
  lr03: { n: "0–3 km lapse rate (°C/km)", max: 10, d: 1 },
  lr75: { n: "700–500 hPa lapse rate (°C/km)", max: 10, d: 1 },
  srh05: { n: "0–500 m SRH", max: 200, d: 0 },
  s6: { n: "0–6 km bulk shear (kt)", max: 70, d: 0 },
  s1: { n: "0–1 km bulk shear (kt)", max: 40, d: 0 },
  srh1: { n: "0–1 km storm-relative helicity", max: 400, d: 0 },
  srh3: { n: "0–3 km storm-relative helicity", max: 500, d: 0 },
  gust: { n: "Surface wind gust (kt)", max: 50, d: 0 },
  uh: { n: "Max updraft helicity 2–5 km, REFS only (m²/s²)", max: 150, d: 0 },
};
const MODELS = [
  { k: "hrrr", n: "HRRR", ids: ["ncep_hrrr_conus", "gfs_hrrr"], days: 3, c: 1 },
  { k: "rrfs", n: "RRFS", ids: ["ncep_rrfs_conus"], days: 4, c: 2 },
  {
    k: "gfs",
    n: "GFS",
    ids: ["gfs_global", "ncep_gfs_global", "ncep_gfs025"],
    days: 7,
    c: 3,
  },
  { k: "ecmwf", n: "ECMWF", ids: ["ecmwf_ifs025", "ecmwf_ifs"], days: 7, c: 4 },
  {
    k: "icon",
    n: "ICON",
    ids: ["icon_global", "icon_seamless"],
    days: 7,
    c: 5,
  },
  { k: "refs", n: "REFS mean", local: 1, c: 0 },
];
if (!MODELS.some((m) => m.k === S.mk)) S.mk = "hrrr";
const mName = () => MODELS.find((m) => m.k === S.mk).n;
const MEANK = [
  "ehi",
  "lr03",
  "lr75",
  "srh05",
  "cape",
  "cin",
  "gust",
  "s6",
  "s1",
  "s3",
  "srh1",
  "srh3",
  "stp",
  "scp",
  "sherb",
  "lcl",
];
function meanH(mem) {
  const T = [...new Set(mem.flatMap((m) => m.h.map((q) => +q.t)))].sort(
      (a, b) => a - b,
    ),
    out = [];
  const avg = (a) => {
    a = a.filter((v) => v != null && !isNaN(v));
    return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  };
  for (const t of T) {
    const cs = mem.map((m) => m.h.find((q) => +q.t === t)).filter(Boolean);
    if (!cs.length) continue;
    const o = { t: new Date(t), n: cs.length, li: null };
    for (const k of MEANK) o[k] = avg(cs.map((c) => c[k]));
    const uh = cs.map((c) => c.uh).filter((v) => v != null);
    o.uh = uh.length ? Math.max(...uh) : null;
    o.P = [];
    for (let z = 10; z <= 6010; z += 250)
      o.P.push({
        z,
        u: avg(cs.map((c) => interp(c.P, z, "u"))),
        v: avg(cs.map((c) => interp(c.P, z, "v"))),
        t: avg(cs.map((c) => interp(c.P, z, "t"))),
      });
    o.rm = [avg(cs.map((c) => c.rm[0])), avg(cs.map((c) => c.rm[1]))];
    out.push(o);
  }
  return out;
}
// REFS comes from data/refs.json, built hourly by the Update REFS action (pipeline/refs.py)
async function loadRefs(m) {
  try {
    const j = await get("data/refs.json?t=" + Math.floor(Date.now() / 6e5));
    if (!j.cycle) throw Error("Awaiting first Update REFS workflow");
    if (
      !Number.isFinite(Date.parse(j.cycle)) ||
      Date.now() - Date.parse(j.cycle) > 18 * 3600000
    )
      throw Error("REFS stale or missing cycle");
    if (!j.members || !j.members.length)
      throw new Error("not built yet: run the Update REFS action");
    const now = Date.now() - 36e5,
      R = {},
      M = {};
    for (const s of SITES) {
      const sd = j.sites && j.sites[s.id];
      if (!sd) continue;
      const mem = [];
      for (const mb of j.members) {
        const H = Object.assign({ time: j.time }, sd.members[mb] || {}),
          h = [];
        j.time.forEach((t, i) => {
          const d = new Date(t + ":00Z");
          if (+d < now) return;
          const c = compute(H, i, sd.elevation || 0);
          if (c) {
            c.t = d;
            c.uh = H.updraft_helicity ? H.updraft_helicity[i] : null;
            h.push(c);
          }
        });
        if (h.length) mem.push({ id: mb, h });
      }
      if (mem.length) {
        R[s.id] = mem;
        M[s.id] = { h: meanH(mem) };
      }
    }
    if (!Object.keys(M).length)
      throw new Error("the stored run (" + j.cycle + ") has no current hours");
    S.refs = {
      cycle: j.cycle,
      members: j.members,
      sites: R,
      warn: j.warning || "",
      missing: j.missing_fields || [],
    };
    S.models.refs = M;
    feed(
      m.n,
      true,
      "run " +
        j.cycle +
        ", " +
        j.members.length +
        " members" +
        (S.refs.missing.length ? ", missing " + S.refs.missing.join(" ") : "") +
        (S.refs.warn ? ". " + S.refs.warn : ""),
    );
  } catch (e) {
    S.refs = null;
    delete S.models.refs;
    feed(
      m.n,
      false,
      /404/.test(e.message) ? "data/refs.json not found" : e.message,
    );
  }
  if (m.k === S.mk) {
    renderEnv();
    renderBrief();
  } else {
    renderCmp();
    renderRefs();
    refreshViews();
  }
}
function renderRefs() {
  const k = $("#hParam").value,
    p = PARAMS[k],
    mem = S.refs && S.refs.sites[S.site];
  $("#refsTitle").textContent = "REFS members: " + p.n;
  if (!mem) {
    $("#cRefs").innerHTML =
      '<p class="mute">' +
      (feeds["REFS mean"] && !feeds["REFS mean"].ok
        ? "REFS data is not available (" + esc(feeds["REFS mean"].msg) + ")."
        : "Loading REFS…") +
      "</p>";
    $("#refsNote").textContent = "";
    return;
  }
  const mh = S.models.refs[S.site].h,
    x = mh.map((q) => q.t),
    col = (h) => {
      const mp = new Map(h.map((q) => [+q.t, q[k]]));
      return x.map((t) => {
        const v = mp.get(+t);
        return v == null ? null : v;
      });
    };
  lineChart("#cRefs", {
    x,
    d: p.d,
    series: mem
      .map((m) => ({ n: m.id, c: cv(1), w: 1.2, v: col(m.h) }))
      .concat([
        {
          n: k === "uh" ? "Ensemble max" : "Mean",
          c: cv(0),
          w: 2.6,
          v: col(mh),
        },
      ]),
    legend: [
      { n: mem.length + " members", c: cv(1) },
      { n: k === "uh" ? "Ensemble max" : "Mean", c: cv(0) },
    ],
  });
  $("#refsNote").textContent =
    "REFS run " +
    S.refs.cycle.replace("T", " ") +
    ", " +
    mem.length +
    " members, hourly to 36 hours then 3-hourly to 60. " +
    (S.refs.warn || "");
}
async function loadModel(m) {
  if (m.local) return loadRefs(m);
  let err = "no usable hours";
  for (const id of m.ids) {
    try {
      const u =
        "https://api.open-meteo.com/v1/forecast?latitude=" +
        SITES.map((s) => s.lat).join(",") +
        "&longitude=" +
        SITES.map((s) => s.lon).join(",") +
        "&hourly=" +
        OMV.join(",") +
        "&models=" +
        id +
        "&wind_speed_unit=ms&timezone=GMT&forecast_days=" +
        m.days;
      let j = await get(u, "json", 45000);
      if (!Array.isArray(j)) j = [j];
      const M = {};
      const now = Date.now() - 36e5;
      j.forEach((r, idx) => {
        const s = SITES[idx],
          H = r.hourly;
        if (!H || !s) return;
        const h = [];
        H.time.forEach((t, i) => {
          const d = new Date(t + ":00Z");
          if (+d < now) return;
          const c = compute(H, i, r.elevation || 0);
          if (c) {
            c.t = d;
            h.push(c);
          }
        });
        if (h.length) M[s.id] = { h };
      });
      if (!Object.keys(M).length) continue;
      S.models[m.k] = M;
      const any = Object.values(M)[0].h;
      feed(
        m.n,
        true,
        id +
          ", " +
          any.length +
          " hours, " +
          Object.keys(M).length +
          " locations" +
          (any.every((q) => q.cape == null) ? ", no CAPE returned" : ""),
      );
      err = "";
      break;
    } catch (e) {
      err = e.message;
    }
  }
  if (err) {
    delete S.models[m.k];
    feed(m.n, false, err);
  }
  if (m.k === S.mk) {
    renderEnv();
    renderBrief();
  } else {
    renderCmp();
    refreshViews();
  }
}
async function loadModels() {
  const sel = MODELS.find((m) => m.k === S.mk);
  const others = [sel, ...MODELS.filter((m) => m !== sel)].filter(
    (m) => !m.local,
  );
  async function worker() {
    while (others.length) await loadModel(others.shift());
  }
  await Promise.all([
    loadRefs(MODELS.find((m) => m.local)),
    worker(),
    worker(),
  ]);
}
function setModel(k) {
  S.mk = k;
  store.set("ecfl.model", k);
  $("#eModel").value = k;
  $("#bModel").value = k;
  renderEnv();
  renderBrief();
}
function renderCmp() {
  const k = $("#hParam").value,
    p = PARAMS[k];
  $("#cmpTitle").textContent = p.n + " by model";
  const Ls = MODELS.filter((m) => S.models[m.k] && S.models[m.k][S.site]);
  if (!Ls.length) {
    $("#cModels").innerHTML =
      '<p class="mute">No model has loaded for this location yet.</p>';
    return;
  }
  const H = (m) => S.models[m.k][S.site].h,
    long = Ls.reduce((a, b) =>
      +H(b)[H(b).length - 1].t > +H(a)[H(a).length - 1].t ? b : a,
    ),
    x = H(long).map((q) => q.t);
  lineChart("#cModels", {
    x,
    d: p.d,
    series: Ls.map((m) => {
      const mp = new Map(H(m).map((q) => [+q.t, q[k]]));
      return {
        n: m.n,
        c: cv(m.c),
        v: x.map((t) => {
          const v = mp.get(+t);
          return v == null ? null : v;
        }),
      };
    }),
  });
}
const mix = (t) =>
  `color-mix(in oklab, var(--heat1) ${Math.round(Math.max(0, Math.min(1, t)) * 100)}%, var(--heat0))`;
function renderHeat() {
  const MN = mName();
  $("#envStamp").textContent =
    S.mk === "refs"
      ? S.refs
        ? "REFS run " +
          S.refs.cycle.replace("T", " ") +
          ", decoded from NOAA GRIB by this repo"
        : "REFS from data/refs.json"
      : MN + " point data via Open-Meteo";
  if (!S.model) {
    $("#heatLegend").innerHTML = "";
    $("#heatTitle").textContent = MN;
    $("#heat").innerHTML =
      '<p class="mute">' +
      (feeds[MN] && !feeds[MN].ok
        ? MN + " did not load (" + esc(feeds[MN].msg) + "). Pick another model."
        : "Loading " + MN + "…") +
      "</p>";
    return;
  }
  const k = $("#hParam").value,
    p = PARAMS[k];
  const ids = SITES.filter((s) => S.model[s.id]);
  const ref = [
    ...new Set(
      ids.flatMap((s) =>
        S.model[s.id].h.map((q) => Math.floor(+q.t / 10800000) * 10800000),
      ),
    ),
  ]
    .sort()
    .map((t) => ({ t: new Date(t) }));
  $("#heatTitle").textContent =
    p.n + " — " + MN + ", all locations, " + ref.length + " three-hour windows";
  const steps = [];
  for (let i = 0; i < ref.length; i++) steps.push(i);
  const cw = ref.length > 100 ? 21 : ref.length > 60 ? 30 : 44,
    ch = 22,
    lx = 150,
    top = 30,
    W = lx + steps.length * cw + 6,
    Hh = top + ids.length * ch + 4;
  let s = `<svg viewBox="0 0 ${W} ${Hh}" style="min-width:${W}px;height:${Hh}px" role="img" aria-label="${esc(p.n)} heatmap">`;
  steps.forEach((i, c) => {
    const t = ref[i].t;
    if (
      new Date(
        t.toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC",
      ).getUTCHours() < 3
    ) {
      s += `<text x="${lx + c * cw}" y="12">${DOW[new Date(t.toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC").getUTCDay()]} ${t.getUTCMonth() + 1}/${new Date(t.toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC").getUTCDate()}</text><line x1="${lx + c * cw - 1}" x2="${lx + c * cw - 1}" y1="16" y2="${Hh}" stroke="var(--line)"/>`;
    }
  });
  ids.forEach((st, r) => {
    const h = S.model[st.id].h;
    s += `<text x="0" y="${top + r * ch + 15}" style="font-size:13px;fill:var(--ink);cursor:pointer${st.id === S.site ? ";font-weight:600" : ""}" data-site="${st.id}">${st.name}</text>`;
    steps.forEach((i, c) => {
      const vs = h
        .filter((q) => q.t >= ref[i].t && q.t - ref[i].t < 10800000)
        .map((q) => q[k])
        .filter(Number.isFinite);
      if (!vs.length) return;
      const v = Math.max(...vs);
      s += `<rect x="${lx + c * cw}" y="${top + r * ch}" width="${cw - 2}" height="${ch - 2}" rx="2" fill="${mix(v / p.max)}" data-site="${st.id}" data-tip="${st.name} · ${etfmt(ref[i].t)} ET (${zfmt(ref[i].t)}) · ${v.toFixed(p.d)}"/>`;
    });
  });
  $("#heat").innerHTML = s + '</svg><div id="heattip"></div>';
  $("#heatLegend").innerHTML = [0, 0.25, 0.5, 0.75, 1]
    .map(
      (f) =>
        `<span><i style="height:12px;background:${mix(f)}"></i>${(f * p.max).toFixed(p.max < 10 ? 1 : 0)}${f === 1 ? "+" : ""}</span>`,
    )
    .join("");
  const tip = $("#heattip");
  $("#heat").onmousemove = (e) => {
    const d = e.target.dataset.tip;
    if (!d) {
      tip.style.display = "none";
      return;
    }
    const b = $("#heat").getBoundingClientRect();
    tip.textContent = d;
    tip.style.display = "block";
    tip.style.left =
      Math.min(
        e.clientX - b.left + $("#heat").scrollLeft + 12,
        $("#heat").scrollWidth - 260,
      ) + "px";
    tip.style.top = e.clientY - b.top - 34 + "px";
  };
  $("#heat").onmouseleave = () => (tip.style.display = "none");
  $("#heat").onclick = (e) => {
    if (e.target.dataset.site) setSite(e.target.dataset.site);
  };
}
function lineChart(sel, { x, series, yMax, d = 0, ref, daily, legend }) {
  const box = $(sel);
  const W = 560,
    H = 210,
    L = 40,
    R = 10,
    T = 10,
    B = 24;
  const n = x.length;
  if (!n) {
    box.innerHTML = '<p class="mute">No data.</p>';
    return;
  }
  let mn = Math.min(0, ...series.flatMap((s) => s.v.filter(Number.isFinite))),
    mx = yMax || 0;
  series.forEach((s) =>
    s.v.forEach((v) => {
      if (v > mx) mx = v;
    }),
  );
  mx = mx || 1;
  const X = (i) => L + ((W - L - R) * i) / (n - 1 || 1),
    Y = (v) => T + (H - T - B) * (1 - (v - mn) / (mx - mn));
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  for (let g = 0; g <= 4; g++) {
    const v = mn + ((mx - mn) * g) / 4;
    s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-width="${g ? 0.6 : 1}"/><text x="${L - 5}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(mx < 10 ? 1 : 0)}</text>`;
  }
  x.forEach((t, i) => {
    const lt = new Date(
      t.toLocaleString("en-US", { timeZone: "America/New_York" }) + " UTC",
    );
    if (daily) {
      if (i % 7 === 0)
        s += `<line x1="${X(i)}" x2="${X(i)}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-width=".6"/><text x="${X(i) + 3}" y="${H - 7}">${lt.getUTCMonth() + 1}/${lt.getUTCDate()}</text>`;
    } else if (lt.getUTCHours() === 0)
      s += `<line x1="${X(i)}" x2="${X(i)}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-width=".6"/><text x="${X(i) + 3}" y="${H - 7}">${DOW[lt.getUTCDay()]}</text>`;
  });
  if (ref != null && ref <= mx)
    s += `<line x1="${L}" x2="${W - R}" y1="${Y(ref)}" y2="${Y(ref)}" stroke="var(--mute)" stroke-dasharray="4 4"/>`;
  series.forEach((se) => {
    let dd = "",
      pen = false;
    se.v.forEach((v, i) => {
      if (v == null || isNaN(v)) {
        pen = false;
        return;
      }
      dd += (pen ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1);
      pen = true;
    });
    s += `<path d="${dd}" fill="none" stroke="${se.c}" stroke-width="${se.w || 2}" stroke-linejoin="round"/>`;
  });
  s += `<line class="x" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-width="1" style="display:none"/></svg>`;
  box.innerHTML =
    s +
    (series.length > 1
      ? '<div class="legend">' +
        (legend || series)
          .map(
            (se) =>
              `<span><i style="background:${se.c}"></i>${esc(se.n)}</span>`,
          )
          .join("") +
        "</div>"
      : "") +
    '<div class="tip"></div>';
  const svg = box.querySelector("svg"),
    xl = box.querySelector(".x"),
    tip = box.querySelector(".tip");
  svg.onmousemove = (e) => {
    const b = svg.getBoundingClientRect();
    const i = Math.max(
      0,
      Math.min(
        n - 1,
        Math.round(
          ((((e.clientX - b.left) / b.width) * W - L) / (W - L - R)) * (n - 1),
        ),
      ),
    );
    xl.setAttribute("x1", X(i));
    xl.setAttribute("x2", X(i));
    xl.style.display = "";
    tip.innerHTML =
      (daily
        ? "<b>" +
          DOW[x[i].getUTCDay()] +
          " " +
          (x[i].getUTCMonth() + 1) +
          "/" +
          x[i].getUTCDate() +
          "</b><br>"
        : "<b>" + etfmt(x[i]) + " ET</b> (" + zfmt(x[i]) + ")<br>") +
      series
        .map(
          (se) =>
            `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${se.c}"></span> ${esc(se.n)}: ${se.v[i] == null ? "–" : se.v[i].toFixed(d)}`,
        )
        .join("<br>");
    tip.style.display = "block";
    const px = e.clientX - b.left;
    tip.style.left =
      (px > b.width * 0.6 ? px - tip.offsetWidth - 12 : px + 12) + "px";
    tip.style.top = "8px";
  };
  svg.onmouseleave = () => {
    xl.style.display = "none";
    tip.style.display = "none";
  };
}
const cv = (n) => (n ? `var(--c${n})` : "var(--ink)");
function renderSite() {
  const st = SITES.find((s) => s.id === S.site) || SITES[0];
  $("#siteTitle").textContent = st.name;
  $$("#siteChips button").forEach((b) =>
    b.classList.toggle("on", b.dataset.s === st.id),
  );
  const d = S.model && S.model[st.id];
  if (!d) {
    ["#cCape", "#cShear", "#cSrh", "#cComp", "#hodo", "#hodoStats"].forEach(
      (c) => ($(c).innerHTML = ""),
    );
    return;
  }
  const h = d.h,
    x = h.map((q) => q.t),
    col = (k) => h.map((q) => q[k]);
  lineChart("#cCape", {
    x,
    series: [{ n: "CAPE", c: cv(2), v: col("cape") }],
    yMax: 1000,
  });
  lineChart("#cShear", {
    x,
    series: [
      { n: "0–6 km", c: cv(1), v: col("s6") },
      { n: "0–3 km", c: cv(3), v: col("s3") },
      { n: "0–1 km", c: cv(4), v: col("s1") },
    ],
    yMax: 40,
    ref: 40,
  });
  lineChart("#cSrh", {
    x,
    series: [
      { n: "0–3 km", c: cv(1), v: col("srh3") },
      { n: "0–1 km", c: cv(4), v: col("srh1") },
    ],
    yMax: 200,
    ref: 150,
  });
  lineChart("#cComp", {
    x,
    series: [
      { n: "STP", c: cv(4), v: col("stp") },
      { n: "SCP", c: cv(1), v: col("scp") },
      { n: "SHERBS3", c: cv(3), v: col("sherb") },
    ],
    yMax: 2,
    d: 1,
    ref: 1,
  });
  $("#hodoT").max = h.length - 1;
  if (+$("#hodoT").value > h.length - 1) $("#hodoT").value = 0;
  renderHodo();
}
function renderHodo() {
  const d = S.model && S.model[S.site];
  if (!d) return;
  const q = d.h[+$("#hodoT").value] || d.h[0];
  $("#hodoStamp").textContent = etfmt(q.t) + " ET · " + zfmt(q.t);
  const pts = [];
  for (let z = 10; z <= 6000; z += 250)
    pts.push({ z, u: interp(q.P, z, "u") * KT, v: interp(q.P, z, "v") * KT });
  let m = 30;
  pts.forEach((p) => (m = Math.max(m, Math.hypot(p.u, p.v))));
  m = Math.ceil(m / 10) * 10;
  const C = 150,
    sc = 135 / m,
    X = (u) => C + u * sc,
    Y = (v) => C - v * sc;
  let s = `<svg viewBox="0 0 300 300" role="img" aria-label="Hodograph">`;
  for (let r = 10; r <= m; r += 10)
    s +=
      `<circle cx="${C}" cy="${C}" r="${r * sc}" fill="none" stroke="var(--line)"/>` +
      (r % 20 === 0 || m <= 40
        ? `<text x="${C + r * sc + 2}" y="${C - 2}">${r}</text>`
        : "");
  s += `<line x1="${C - 140}" x2="${C + 140}" y1="${C}" y2="${C}" stroke="var(--line)"/><line y1="${C - 140}" y2="${C + 140}" x1="${C}" x2="${C}" stroke="var(--line)"/>`;
  const seg = (a, b, c) => {
    const p = pts.filter((k) => k.z >= a && k.z <= b + 10);
    s += `<path d="${p.map((k, i) => (i ? "L" : "M") + X(k.u).toFixed(1) + " " + Y(k.v).toFixed(1)).join("")}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
  };
  seg(0, 1010, cv(4));
  seg(1010, 3010, cv(2));
  seg(3010, 6010, cv(1));
  const rx = X(q.rm[0] * KT),
    ry = Y(q.rm[1] * KT);
  s += `<circle cx="${rx}" cy="${ry}" r="5" fill="none" stroke="var(--ink)" stroke-width="2"/><text x="${rx + 8}" y="${ry + 4}" style="fill:var(--ink)">RM</text></svg>`;
  $("#hodo").innerHTML =
    s +
    `<div class="legend"><span><i style="background:${cv(4)}"></i>0–1 km</span><span><i style="background:${cv(2)}"></i>1–3 km</span><span><i style="background:${cv(1)}"></i>3–6 km</span></div>`;
  const rmS = Math.hypot(q.rm[0], q.rm[1]) * KT,
    rmD = ((Math.atan2(-q.rm[0], -q.rm[1]) * 180) / Math.PI + 360) % 360;
  $("#hodoStats").innerHTML =
    "<table>" +
    [
      ["CAPE", q.cape == null ? "–" : Math.round(q.cape) + " J/kg"],
      ["CIN", q.cin == null ? "–" : Math.round(q.cin) + " J/kg"],
      ["LCL (est.)", q.lcl == null ? "–" : Math.round(q.lcl) + " m"],
      ["0–6 km shear", Math.round(q.s6) + " kt"],
      ["0–1 km shear", Math.round(q.s1) + " kt"],
      ["0–1 km SRH", Math.round(q.srh1)],
      ["0–3 km SRH", Math.round(q.srh3)],
      [
        "STP / SCP",
        q.stp == null ? "–" : q.stp.toFixed(1) + " / " + q.scp.toFixed(1),
      ],
      ["SHERBS3", q.sherb == null ? "–" : q.sherb.toFixed(2)],
      [
        "Right-mover motion",
        String(Math.round(rmD)).padStart(3, "0") +
          "° at " +
          Math.round(rmS) +
          " kt",
      ],
    ]
      .map(
        (r) =>
          `<tr><td>${r[0]}</td><td style="text-align:right" class="num">${r[1]}</td></tr>`,
      )
      .join("") +
    '</table><p class="mute">Rings in knots.</p>';
}
let ensTok = 0;
async function loadEns() {
  const st = SITES.find((s) => s.id === $("#ensSite").value) || SITES[0],
    tok = ++ensTok;
  $("#cEns").innerHTML = '<p class="mute">Loading GEFS members…</p>';
  let j = null,
    lab = "";
  for (const [m, days, l] of [
    ["gfs05", 35, "35-day GEFS"],
    ["gfs025", 16, "16-day GEFS"],
  ]) {
    try {
      j = await get(
        `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${st.lat}&longitude=${st.lon}&hourly=cape&models=${m}&timezone=GMT&forecast_days=${days}`,
        "json",
        40000,
      );
      if (j.hourly && j.hourly.time) {
        lab = l;
        break;
      }
    } catch (e) {
      j = null;
    }
  }
  if (tok !== ensTok) return;
  if (!j || !j.hourly) {
    feed("GEFS ensemble", false, "no response");
    $("#cEns").innerHTML = '<p class="mute">Ensemble data did not load.</p>';
    return;
  }
  const keys = Object.keys(j.hourly).filter((k) => /^cape/.test(k)),
    T = j.hourly.time,
    days = {};
  T.forEach((t, i) => {
    const d = t.slice(0, 10);
    (days[d] = days[d] || []).push(i);
  });
  const dk = Object.keys(days),
    x = dk.map((d) => new Date(d + "T17:00Z"));
  const P = (th) =>
    dk.map((d) => {
      let n = 0,
        tot = 0;
      for (const k of keys) {
        const vals = days[d]
          .map((i) => j.hourly[k][i])
          .filter((v) => v != null);
        if (!vals.length) continue;
        tot++;
        if (Math.max(...vals) >= th) n++;
      }
      return tot ? (100 * n) / tot : null;
    });
  feed("GEFS ensemble", true, keys.length + " members, " + lab);
  $("#ensTitle").textContent =
    "GEFS ensemble chance of instability, " +
    st.name +
    " (" +
    lab +
    ", " +
    keys.length +
    " members)";
  lineChart("#cEns", {
    x,
    series: [
      { n: "CAPE ≥ 500 J/kg", c: cv(1), v: P(500) },
      { n: "CAPE ≥ 1000 J/kg", c: cv(2), v: P(1000) },
      { n: "CAPE ≥ 2000 J/kg", c: cv(4), v: P(2000) },
    ],
    yMax: 100,
    daily: 1,
  });
  // weekly ticks read better than daily on a 35-day axis
}
function setSite(id) {
  S.site = id;
  store.set("ecfl.site", id);
  renderEnv();
}
function renderEnv() {
  refreshViews();
  renderHeat();
  renderSite();
  renderCmp();
  renderRefs();
}

/* ---------- shell ---------- */
const VIEWS = [
  "models",
  "verification",
  "florida",
  "brief",
  "live",
  "outlooks",
  "environment",
  "guidance",
  "sources",
];
let ensLoaded = false,
  discLoaded = false;
function route() {
  const v = VIEWS.includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "brief";
  $$("section.view").forEach((s) =>
    s.classList.toggle("on", s.id === "v-" + v),
  );
  $$("#tabs a").forEach((a) =>
    a.classList.toggle("on", a.getAttribute("href") === "#" + v),
  );
  window.scrollTo({ top: 0, behavior: "instant" });
  refreshViews();
  if (v === "live") {
    initMap();
    setTimeout(() => map && map.invalidateSize(), 50);
    if (!$("#radarShots").children.length) window.showRadar();
  }
  if (v === "guidance" && !ensLoaded) {
    ensLoaded = true;
    loadEns();
  }
  if (v === "outlooks" && !discLoaded) {
    discLoaded = true;
    loadDisc();
  }
}
function tick() {
  const d = new Date();
  $("#clock").textContent =
    d.toISOString().slice(11, 16) +
    "Z · " +
    d.toLocaleString("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    }) +
    " ET";
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $("#bTheme").textContent = t === "dark" ? "Light" : "Dark";
  store.set("fl.theme", t);
}
function init() {
  setTheme(store.get("fl.theme", "dark"));
  tick();
  setInterval(tick, 15000);
  $("#bTheme").onclick = () =>
    setTheme(
      document.documentElement.dataset.theme === "dark" ? "light" : "dark",
    );
  $("#bZoom").onclick = (e) => {
    const on = document.body.classList.toggle("zoomse");
    e.target.setAttribute("aria-pressed", on);
  };
  $("#bCreate").onclick = async () => {
    try {
      const { openBriefing } = await import("./briefing.jsx");
      openBriefing({
        S,
        SITES,
        CAT,
        OL,
        feeds,
        atPoint,
        fval,
        pp,
        counties,
        EC,
        evOf,
        mName,
        notes: () => $("#notes").value,
      });
    } catch {
      alert(
        "Could not load the briefing editor. Reload the page and try again.",
      );
    }
  };
  $("#bPresent").onclick = () => {
    const on = document.body.classList.toggle("present");
    $("#bPresent").textContent = on ? "Exit presentation" : "Present brief";
    $("#notesShow").textContent = on ? $("#notes").value : "";
    if (on) {
      location.hash = "brief";
      document.documentElement.requestFullscreen &&
        document.documentElement.requestFullscreen().catch(() => {});
    } else document.fullscreenElement && document.exitFullscreen();
  };
  $("#bCopy").onclick = async (e) => {
    const txt =
      "Florida severe weather brief — " +
      $("#briefStamp").textContent +
      "\n\n" +
      bluf()
        .map((t) => "• " + t)
        .join("\n") +
      ($("#notes").value ? "\n\nForecaster notes: " + $("#notes").value : "");
    try {
      await navigator.clipboard.writeText(txt);
      e.target.textContent = "Copied";
    } catch (x) {
      e.target.textContent = "Copy blocked by browser";
    }
    setTimeout(() => (e.target.textContent = "Copy brief text"), 2000);
  };
  $("#notes").value = store.get("fl.notes", "");
  $("#notes").oninput = (e) => store.set("fl.notes", e.target.value);
  $("#lightbox").onclick = () => $("#lightbox").classList.remove("on");
  document.addEventListener(
    "keydown",
    (e) => e.key === "Escape" && $("#lightbox").classList.remove("on"),
  );
  $("#convOnly").onchange = renderAlerts;
  [1, 2, 3].forEach((d) => {
    const b = el("button", { "data-d": d }, "Day " + d);
    b.onclick = () => renderOutlookTab(d);
    $("#olDays").append(b);
  });
  [1, 2, 3, 4, 5, 6, 7, 8].forEach((d) => {
    const b = el("button", { "data-d": d }, "Day " + d);
    b.onclick = () => renderCompare(d);
    $("#cmpDays").append(b);
  });
  $("#hParam").innerHTML = Object.entries(PARAMS)
    .map(([k, p]) => `<option value="${k}">${p.n}</option>`)
    .join("");
  $("#hParam").onchange = () => {
    renderHeat();
    renderCmp();
    renderRefs();
  };
  for (const id of ["#eModel", "#bModel"]) {
    $(id).innerHTML = MODELS.map(
      (m) => `<option value="${m.k}">${m.n}</option>`,
    ).join("");
    $(id).value = S.mk;
    $(id).onchange = (e) => setModel(e.target.value);
  }
  SITES.forEach((s) => {
    const b = el("button", { "data-s": s.id }, s.name);
    b.onclick = () => setSite(s.id);
    $("#siteChips").append(b);
  });
  $("#ensSite").innerHTML = SITES.map(
    (s) => `<option value="${s.id}">${s.name}</option>`,
  ).join("");
  $("#ensSite").value = S.site;
  $("#ensSite").onchange = loadEns;
  $("#hodoT").oninput = () => {
    renderHodo();
    refreshViews();
  };
  renderStatic();
  renderOutlookTab(1);
  renderCompare(5);
  renderBrief();
  window.addEventListener("hashchange", route);
  route();
  setInterval(() => {
    const a = feeds["NWS alerts"];
    if (a?.ok && Date.now() - a.t > 210000) {
      S.alerts = [];
      feed("NWS alerts", false, "Last success over 3.5 minutes ago");
      renderAlerts();
      renderBrief();
    } else if (
      S.alerts.some((x) => Date.parse(x.properties.expires) <= Date.now())
    ) {
      S.alerts = S.alerts.filter(
        (x) => !(Date.parse(x.properties.expires) <= Date.now()),
      );
      renderAlerts();
      renderBrief();
    }
  }, 15000);
  const fast = () => {
    loadAlerts();
    loadMDs();
    loadLSRs();
  };
  async function loadHistory() {
    try {
      history = await get("data/history.json");
      feed("Archive", true, history.length + " forecasts");
      refreshViews();
    } catch (e) {
      feed("Archive", false, e.message);
    }
  }
  const all = () => {
    loadHistory();
    fast();
    loadOutlooks();
    loadModels();
    refreshRadar();
  };
  all();
  setInterval(loadHistory, 36e5);
  setInterval(fast, 12e4);
  setInterval(refreshRadar, 3e5);
  setInterval(loadOutlooks, 9e5);
  setInterval(loadModels, 36e5);
  $("#bRefresh").onclick = () => {
    all();
    if (discLoaded) loadDisc();
    if (ensLoaded) loadEns();
  };
}
init();
