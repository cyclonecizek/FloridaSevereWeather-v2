import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Profile, Florida, Models, History, Analog } from "./analysis";
type Site = { name: string; id: string; lat: number; lon: number };
const roots = new Map();
const centers: Record<string, [string, number, number][]> = {
  "North Florida": [
    ["Pensacola", 30.42, -87.22],
    ["Tallahassee", 30.44, -84.28],
    ["Jacksonville", 30.33, -81.66],
    ["Gainesville", 29.65, -82.32],
  ],
  "West Central Florida": [
    ["Tampa", 27.95, -82.46],
    ["Sarasota", 27.34, -82.54],
    ["Lakeland", 28.04, -81.95],
  ],
  "South Florida": [
    ["Miami", 25.76, -80.19],
    ["Naples", 26.14, -81.79],
    ["West Palm Beach", 26.71, -80.05],
    ["Key West", 24.56, -81.78],
  ],
};
let api: any, selectPoint: any;
export function openPoint(site: Site, key: string) {
  selectPoint([site, key]);
  document.querySelector("#overview")?.scrollIntoView();
}
const hour = (t: Date) => t.toISOString().slice(11, 16) + "Z";
function Status({ a }) {
  const f = a.feeds["NWS alerts"],
    active = a.EC().filter((x) => a.evOf(x).p <= 2);
  return (
    <div
      className={
        "strip " + (!f?.ok ? "unknown" : active.length ? "urgent" : "")
      }
    >
      <a
        href="https://www.weather.gov/alerts/fl"
        target="_blank"
        rel="noopener"
      >
        {f?.ok
          ? "NWS · " +
            hour(f.t) +
            " · " +
            active.length +
            " tornado / severe thunderstorm warnings in East Central FL"
          : f
            ? "NWS alerts unavailable · check official alerts ↗"
            : "Checking NWS alerts…"}
      </a>
      <span>
        Experimental guidance · <a href="#sources">Feed status</a>
      </span>
    </div>
  );
}
function Overview({ a }) {
  const { S, SITES, L, OL, CAT, atPoint, cellColor, dayLabel } = a;
  const local = SITES.find((s) => s.id === S.site) || SITES[0];
  const [region, regionSet] = useState("East Central Florida");
  const [custom, setCustom] = useState<Site>({
    name: "Custom",
    id: "custom",
    lat: 28.49,
    lon: -80.58,
  });
  const [pt, setPt] = useState<[Site, string]>([local, "d1cat"]);
  const [site, key] = pt;
  const layer = OL.find((x) => x.k === key),
    n = layer.day;
  const other = Object.fromEntries(
    Object.entries(centers).map(([r, ls]) => [
      r,
      ls.map(([name, lat, lon]) => ({ name, id: name, lat, lon })),
    ]),
  );
  const regions = {
    "East Central Florida": SITES,
    "Space Coast": SITES.filter((s) =>
      ["TTS", "XMR", "COF", "MLB", "TIX"].includes(s.id),
    ),
    ...other,
    "Central Florida": [...SITES, ...other["West Central Florida"]],
    "All Florida": [...SITES, ...Object.values(other).flat()],
    Custom: [custom],
  };
  selectPoint = ([p, k]) => {
    regionSet("East Central Florida");
    setPt([p, k]);
    a.setSite(p.id);
  };
  const change = (p, k) => {
    setPt([p, k]);
    if (SITES.includes(p)) a.setSite(p.id);
  };
  useEffect(() => {
    if (SITES.includes(site) && site.id !== local.id) {
      if (!regions[region].includes(local)) regionSet("East Central Florida");
      setPt([local, key]);
    }
  }, [S.site]);
  const box = useRef(null),
    m = useRef<any>(null);
  useEffect(() => {
    const map = (m.current = L.map(box.current, {
      zoomSnap: 0.25,
      scrollWheelZoom: false,
      attributionControl: false,
    }));
    L.control
      .attribution({ prefix: false })
      .addTo(map)
      .addAttribution("US Atlas · NOAA / SPC");
    L.geoJSON(a.counties, {
      interactive: false,
      style: {
        color: "#496574",
        weight: 1,
        fillOpacity: 1,
        fillColor: "#233e4b",
      },
    }).addTo(map);
    const obs = new ResizeObserver(() => map.invalidateSize());
    obs.observe(box.current);
    return () => {
      obs.disconnect();
      map.remove();
    };
  }, []);
  const fc = S.ol[key],
    alerts = S.alerts;
  useEffect(() => {
    const map = m.current;
    const g = L.layerGroup().addTo(map);
    if (fc)
      L.geoJSON(fc, {
        interactive: false,
        style: (f) => {
          const v = atFeature(f);
          return {
            color: v || "#c9dbef",
            fillOpacity: v ? 0.45 : 0,
            weight: 1.4,
          };
        },
      }).addTo(g);
    function atFeature(f) {
      return cellColor(layer, a.fval(layer, f));
    }
    for (const x of alerts)
      if (x.geometry && a.evOf(x).p <= 2)
        L.geoJSON(x, { style: { color: a.evOf(x).c, weight: 3 } }).addTo(g);
    const group = regions[region];
    for (const p of group)
      L.circleMarker([p.lat, p.lon], {
        radius: p === site ? 8 : 4,
        weight: 2,
        color: "white",
        fillColor: p === site ? "#20dabf" : "#132332",
        fillOpacity: 1,
      })
        .bindTooltip(p.name)
        .on("click", () => change(p, key))
        .addTo(g);
    map.fitBounds(
      group.map((p) => [p.lat, p.lon]),
      { padding: [32, 32], maxZoom: 8, animate: false },
    );
    return () => g.remove();
  }, [region, site, key, fc, alerts]);
  const val = (k) => atPoint(k, site.lon, site.lat);
  const format = (k) => {
    const r = val(k);
    return !r
      ? "N/A"
      : !r.v
        ? "Outside contours"
        : k.endsWith("cat")
          ? CAT[r.v].n
          : r.v + "%" + (r.cig ? " · CIG " + r.cig : "");
  };
  const id = "d" + n + (n <= 3 ? "cat" : "prob");
  const hs =
    S.model?.[site.id]?.h?.filter((q) => q.t - Date.now() < 48 * 36e5) || [];
  const model = a.MODELS.find((m) => m.k === S.mk);
  const hazards = n < 3 ? ["torn", "wind", "hail"] : ["prob"];
  return (
    <>
      <div className="row sp title">
        <h2>Threat overview</h2>
        <div className="row">
          <select
            aria-label="Region"
            value={region}
            onChange={(e) => {
              regionSet(e.target.value);
              change(regions[e.target.value][0], key);
            }}
          >
            {Object.keys(regions).map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          {region === "Custom" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const p = {
                  ...custom,
                  lat: Number(f.get("lat")),
                  lon: Number(f.get("lon")),
                };
                setCustom(p);
                change(p, key);
              }}
            >
              <input
                type="number"
                aria-label="Latitude"
                required
                name="lat"
                min="24"
                max="32"
                step="any"
                defaultValue={custom.lat}
              />
              <input
                type="number"
                aria-label="Longitude"
                required
                name="lon"
                min="-88"
                max="-79"
                step="any"
                defaultValue={custom.lon}
              />
              <button>Apply</button>
            </form>
          ) : (
            <select
              aria-label="Location"
              value={site.id}
              onChange={(e) =>
                change(
                  regions[region].find((p) => p.id === e.target.value),
                  key,
                )
              }
            >
              {regions[region].map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="split">
        <div className="geo">
          <div ref={box} className="overviewMap" />
          <div className="row sp bar">
            <select
              aria-label="Outlook overlay"
              value={key}
              onChange={(e) => setPt([site, e.target.value])}
            >
              {OL.map((o) => (
                <option key={o.k} value={o.k}>
                  {o.n}
                </option>
              ))}
            </select>
            <a href="#live">Live radar ↗</a>
          </div>
        </div>
        <div className="panel focus">
          <div className="eyebrow">
            SPC DAY {n} · {dayLabel(n)} · {site.lat.toFixed(2)}°N{" "}
            {Math.abs(site.lon).toFixed(2)}°W
          </div>
          <h2>{site.name}</h2>
          <div className="big">
            <i
              style={{
                background:
                  cellColor(
                    OL.find((x) => x.k === id),
                    val(id)?.v,
                  ) || "var(--mute)",
              }}
            />
            {format(id)}
          </div>
          <div className="hazards">
            {hazards.map((h) => (
              <button key={h} onClick={() => setPt([site, "d" + n + h])}>
                <small>
                  {
                    {
                      torn: "Tornado",
                      wind: "Wind",
                      hail: "Hail",
                      prob: "Severe",
                    }[h]
                  }
                </small>
                <strong>{format("d" + n + h)}</strong>
              </button>
            ))}
          </div>
          {SITES.includes(site) &&
            S.changes?.[key] &&
            (() => {
              const [cur, prev] = S.changes[key],
                value = (x) =>
                  !x
                    ? "Outside contours"
                    : layer.t === "cat"
                      ? CAT[x].n
                      : x + "%";
              return (
                <p className="small">
                  {layer.n} since{" "}
                  {new Date(prev.issue)
                    .toISOString()
                    .slice(5, 16)
                    .replace("T", " ")}
                  Z · {value(prev.values[site.id])} →{" "}
                  {value(cur.values[site.id])}
                </p>
              );
            })()}
          <p className="mute small">
            SPC outlook contours at this point. N/A means unavailable. Outlined
            warnings on the map are current regardless of outlook day.
          </p>
          <div className="days">
            {Array.from({ length: 8 }, (_, i) => {
              const k = "d" + (i + 1) + (i < 3 ? "cat" : "prob");
              return (
                <button
                  key={i}
                  className={n === i + 1 ? "on" : ""}
                  onClick={() => setPt([site, k])}
                >
                  D{i + 1}
                </button>
              );
            })}
          </div>
          <div className="row mt">
            <a
              href="#outlooks"
              onClick={() => {
                if (n <= 3) a.renderOutlookTab(n);
              }}
            >
              Outlooks & discussions ↗
            </a>
            {SITES.includes(site) && (
              <a href="#environment" onClick={() => a.setSite(site.id)}>
                Profile ↗
              </a>
            )}
          </div>
        </div>
      </div>
      {SITES.includes(site) && (
        <div className="panel mt">
          <div className="row sp">
            <h3>Next 48 hours · {site.name}</h3>
            <select
              aria-label="Timeline model"
              value={S.mk}
              onChange={(e) => a.setModel(e.target.value)}
            >
              {a.MODELS.map((m) => (
                <option key={m.k} value={m.k}>
                  {m.n}
                </option>
              ))}
            </select>
          </div>
          {hs.length ? (
            <div className="tw">
              <table>
                <tbody>
                  {[
                    ["t", "Valid UTC"],
                    ["cape", "CAPE · J/kg"],
                    ["s6", "0–6 km · kt"],
                    ["srh1", "SRH · 0–1 km"],
                    ["stp", "STP proxy"],
                  ].map(([k, name]) => (
                    <tr key={k}>
                      <th>{name}</th>
                      {hs.map((q) => (
                        <td
                          key={+q.t}
                          title={a.etfmt(q.t) + " ET"}
                          style={{
                            background:
                              k === "t" || q[k] == null
                                ? ""
                                : "rgba(25,175,162," +
                                  Math.min(
                                    0.7,
                                    Math.max(0, q[k] / a.PARAMS[k].max),
                                  ) +
                                  ")",
                          }}
                        >
                          {k === "t"
                            ? a.zfmt(q.t)
                            : (q[k]?.toFixed(k === "stp" ? 1 : 0) ?? "–")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mute">
              {a.feeds[model.n]
                ? "No usable profiles. Try another model."
                : "Loading " + model.n + "…"}
            </p>
          )}
          <small className="mute">
            Available forecast times only · darker teal in light mode or
            brighter teal in dark mode indicates higher values.{" "}
            <a href="#models" onClick={() => a.setSite(site.id)}>
              Compare guidance ↗
            </a>
          </small>
        </div>
      )}
      <hr />
    </>
  );
}
export function update(a) {
  api = a;
  const views = {
    status: Status,
    overview: Overview,
    profiles: Profile,
    models: Models,
    florida: Florida,
    verification: History,
    analogs: Analog,
  };
  for (const [id, View] of Object.entries(views)) {
    const el = document.getElementById(id)!;
    if (!roots.has(id)) roots.set(id, createRoot(el));
    roots.get(id).render(<View a={a} />);
  }
}
