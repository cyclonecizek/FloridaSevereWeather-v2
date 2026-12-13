import React, { useEffect, useState } from "react";
import { fraction, scores } from "./stats.js";
import { interp, KT } from "./met.js";
const num = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : "—");
const pct = (v) => (v == null ? "—" : num(100 * v) + "%");
const metrics = [
  ["cape", "CAPE (J/kg)", 1500],
  ["s6", "0–6 km shear (kt)", 40],
  ["srh1", "0–1 km SRH", 150],
  ["stp", "STP proxy", 1],
  ["uh", "2–5 km UH", 75],
  ["gust", "Gust (kt)", 35],
];
function Picker({ a, model = true }) {
  return (
    <div className="row">
      <select
        aria-label="Analysis station"
        value={a.S.site}
        onChange={(e) => a.setSite(e.target.value)}
      >
        {a.SITES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {model && (
        <select
          aria-label="Profile source"
          value={a.S.mk}
          onChange={(e) => a.setModel(e.target.value)}
        >
          {a.MODELS.map((m) => (
            <option key={m.k} value={m.k}>
              {m.n}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
function Clock({ a, h, index, set }) {
  if (!h.length)
    return <p className="mute">No valid hours available for this selection.</p>;
  return (
    <div className="row mt">
      <span>
        {a.etfmt(h[index].t)} ET · {a.zfmt(h[index].t)}
      </span>
      <input
        style={{ flex: 1 }}
        aria-label="Valid time"
        type="range"
        min="0"
        max={h.length - 1}
        value={index}
        onChange={(e) => set(+e.target.value)}
      />
    </div>
  );
}
function useHour(a) {
  const h = a.S.model?.[a.S.site]?.h || [];
  const [i, set] = useState(0);
  const index = Math.min(i, Math.max(0, h.length - 1));
  return { h, index, set, q: h[index] };
}
export function Profile({ a }) {
  const c = useHour(a),
    { q, h } = c;
  const [key, set] = useState("wind");
  const pos = (p) => (Math.log(1000 / p) / Math.log(1000 / 400)) * 250;
  const x = (v, p) => 175 + v * 4 + pos(p) * 0.54;
  const line = (p, k) => {
    if (k === "t") return p.t;
    if (!p.rh || p.t == null) return null;
    const b = Math.log(p.rh / 100) + (17.625 * p.t) / (243.04 + p.t);
    return (243.04 * b) / (17.625 - b);
  };
  const levels = [400, 500, 600, 700, 800, 850, 925, 950, 975, 1000];
  return (
    <>
      <div className="row sp">
        <h2>Vertical profile</h2>
        <Picker a={a} />
      </div>
      <Clock a={a} {...c} />
      {q && (
        <div className="split mt">
          <div className="panel">
            <h3>Pressure profile · °C</h3>
            {q.P.some((p) => p.p) ? (
              <svg
                viewBox="0 0 490 310"
                role="img"
                aria-label="Skewed temperature and dewpoint by pressure"
              >
                {levels.map((p) => (
                  <g key={p}>
                    <text x="2" y={275 - pos(p)}>
                      {p}
                    </text>
                    <path
                      d={"M45 " + (270 - pos(p)) + "H475"}
                      stroke="var(--line)"
                    />
                  </g>
                ))}
                {[-30, -20, -10, 0, 10, 20, 30, 40].map((v) => (
                  <g key={v}>
                    <path
                      d={"M" + x(v, 1000) + " 270L" + x(v, 400) + " 20"}
                      stroke={v ? "var(--line)" : "#60aad6"}
                    />
                    <text x={x(v, 1000) - 7} y="295">
                      {v}
                    </text>
                  </g>
                ))}
                {["t", "td"].map((k, i) => (
                  <polyline
                    key={k}
                    fill="none"
                    stroke={i ? "var(--ok)" : "#ee7961"}
                    strokeWidth="3"
                    points={q.P.filter((p) => p.p && line(p, k) != null)
                      .map((p) => x(line(p, k), p.p) + "," + (270 - pos(p.p)))
                      .join(" ")}
                  />
                ))}
              </svg>
            ) : (
              <p>Choose a deterministic model for pressure levels.</p>
            )}
            <small className="mute">
              hPa · Red temperature · Green dewpoint where RH is available. No
              parcel trace.
            </small>
          </div>
          <div className="panel">
            <div className="row sp">
              <h3>Time–height</h3>
              <select value={key} onChange={(e) => set(e.target.value)}>
                <option value="wind">Wind speed (kt)</option>
                <option value="t">Temperature (°C)</option>
                <option value="rh">RH (%)</option>
              </select>
            </div>
            <div className="tw">
              <table>
                <tbody>
                  {levels.map((p) => (
                    <tr key={p}>
                      <th>{p}</th>
                      {h.map((r, i) => {
                        const b = r.P.find((z) => z.p === p),
                          v = b
                            ? key === "wind"
                              ? Math.hypot(b.u, b.v) * KT
                              : b[key]
                            : null;
                        return (
                          <td
                            key={i}
                            onClick={() => c.set(i)}
                            style={{
                              cursor: "pointer",
                              background:
                                v == null
                                  ? ""
                                  : "rgba(20,167,166," +
                                    Math.max(
                                      0.06,
                                      Math.min(
                                        0.98,
                                        key === "t" ? (v + 35) / 70 : v / 100,
                                      ),
                                    ) +
                                    ")",
                            }}
                            title={a.zfmt(r.t)}
                          >
                            {num(v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <th>UTC</th>
                    {h.map((r) => (
                      <td key={+r.t}>{a.zfmt(r.t)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mute small">
              Select a cell to change the profile. Pressure in hPa. Dashes
              indicate missing levels.
            </p>
          </div>
        </div>
      )}
      <hr />
    </>
  );
}
export function Models({ a }) {
  const { S, MODELS } = a;
  const [i, set] = useState(0);
  const [cut, change] = useState({});
  const series = (m) => S.models[m.k]?.[S.site]?.h || [];
  const h = [
    ...new Set<number>(MODELS.flatMap((m) => series(m).map((q) => +q.t))),
  ]
    .sort((x, y) => x - y)
    .map((v) => ({ t: new Date(v) }));
  const index = Math.min(i, Math.max(0, h.length - 1)),
    t = h[index]?.t;
  const at = (arr) => arr.find((q) => +q.t === +t);
  const mem = S.refs?.sites[S.site] || [];
  const prior = a.history
    ?.filter(
      (r) =>
        r.site === S.site &&
        r.time === t?.toISOString().slice(0, 16) &&
        r.cycle < S.refs?.cycle,
    )
    .at(-1);
  return (
    <>
      <div className="row sp">
        <h2>Model comparison</h2>
        <Picker a={a} model={false} />
      </div>
      <Clock {...{ a, h, index, set }} />
      <div className="panel mt tw">
        <table>
          <thead>
            <tr>
              <th>Source</th>
              {metrics.map(([k, n]) => (
                <th key={k}>{n}</th>
              ))}
              <th>Retrieved UTC</th>
            </tr>
          </thead>
          <tbody>
            {MODELS.map((m) => {
              const q = at(series(m));
              return (
                <tr key={m.k}>
                  <td>
                    <button
                      onClick={() => {
                        a.setModel(m.k);
                        location.hash = "environment";
                      }}
                    >
                      {m.n}
                    </button>
                  </td>
                  {metrics.map(([k]) => (
                    <td key={k}>{num(q?.[k], k === "stp" ? 2 : 0)}</td>
                  ))}
                  <td>
                    {a.feeds[m.n]?.ok
                      ? a.feeds[m.n].t.toISOString().slice(11, 16)
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <small className="mute">
          Same valid time across models. REFS UH uses the maximum. Retrieval
          time is separate from initialization. Open-Meteo point responses do
          not specify a cycle.
        </small>
      </div>
      <div className="row sp title">
        <h2>REFS member exceedance</h2>
        <span>
          {S.refs?.cycle || a.feeds["REFS mean"]?.msg || "Waiting for REFS"}
        </span>
      </div>
      {mem.length > 0 && (
        <div className="panel tw">
          <table>
            <thead>
              <tr>
                <th>Parameter</th>
                <th>At least</th>
                <th>Members</th>
                <th>Fraction</th>
                <th>Min / median / max</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([k, n, d]) => {
                const vs = mem
                  .map((m) => at(m.h)?.[k])
                  .filter(Number.isFinite)
                  .sort((a, b) => a - b);
                const v = cut[k] ?? d,
                  { p, n: count } = fraction(vs, +v);
                return (
                  <tr key={k}>
                    <td>{n}</td>
                    <td>
                      <input
                        aria-label={n}
                        type="number"
                        step="any"
                        value={v}
                        onChange={(e) =>
                          change({ ...cut, [k]: e.target.value })
                        }
                      />
                    </td>
                    <td>{count} / 5</td>
                    <td>{v === "" ? "—" : pct(p)}</td>
                    <td>
                      {[
                        vs[0],
                        (vs[Math.floor((count - 1) / 2)] +
                          vs[Math.floor(count / 2)]) /
                          2,
                        vs.at(-1),
                      ]
                        .map((x) => num(x, 1))
                        .join(" / ")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mute">
            Raw fractions among available members. These are not calibrated
            severe weather probabilities.
          </p>
        </div>
      )}
      <div className="panel mt">
        <h3>What changed?</h3>
        {prior &&
        Number.isFinite(at(S.models.refs?.[S.site]?.h || [])?.cape) ? (
          <p>
            Mean CAPE change since {prior.cycle} for this valid hour ·{" "}
            {num(at(S.models.refs[S.site].h).cape - prior.cape)} J/kg
          </p>
        ) : (
          <p>Waiting for overlapping archived REFS runs at this valid hour.</p>
        )}
        <a href="#environment">Explore member traces and model time series ↗</a>
      </div>
    </>
  );
}
export function Florida({ a }) {
  const c = useHour(a),
    { q } = c;
  const dr = (u, v) =>
    String(
      Math.round(((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360),
    ).padStart(3, "0") +
    "° / " +
    num(Math.hypot(u, v) * KT) +
    " kt";
  const layer = q?.P.filter((p) => p.p >= 700);
  const mean = (k) => layer.reduce((s, p) => s + p[k], 0) / layer.length;
  return (
    <>
      <div className="row sp">
        <h2>Florida diagnostics</h2>
        <Picker a={a} />
      </div>
      <Clock a={a} {...c} />
      {q && (
        <div className="grid g3 mt">
          {[
            [
              "Coastal flow",
              [
                ["10 m wind", dr(q.P[0].u, q.P[0].v)],
                [
                  "Low-level mean¹",
                  layer.length >= 3 ? dr(mean("u"), mean("v")) : "—",
                ],
                ["Surface dewpoint", num(q.td, 1) + " °C"],
                ["0–3 km lapse rate", num(q.lr03, 1) + " °C/km"],
              ],
            ],
            [
              "High shear / low CAPE",
              [
                ["CAPE", num(q.cape) + " J/kg"],
                ["0–3 km shear", num(q.s3) + " kt"],
                ["SHERBS3", num(q.sherb, 2)],
                ["700–500 lapse rate", num(q.lr75, 1) + " °C/km"],
              ],
            ],
            [
              "Low-level rotation",
              [
                ["0–500 m SRH", num(q.srh05)],
                ["0–1 km SRH", num(q.srh1)],
                ["0–1 km EHI", num(q.ehi, 2)],
                ["Bunkers RM (from)", dr(...q.rm)],
              ],
            ],
          ].map(([title, rows]) => (
            <div className="panel" key={title}>
              <h3>{title}</h3>
              <table>
                <tbody>
                  {rows.map(([n, v]) => (
                    <tr key={n}>
                      <td>{n}</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
      <p className="mute">
        ¹ Arithmetic vector mean of available pressure levels from 1000 to 700
        hPa. Use with observed boundaries. SRH in m²/s².
      </p>
      <div className="panel">
        <h3>Regional observations</h3>
        <div className="row mt">
          {["XMR", "TBW", "MFL", "JAX"].map((id) => (
            <a
              key={id}
              href={
                "https://www.spc.noaa.gov/exper/soundings/last/" + id + ".gif"
              }
              target="_blank"
              rel="noopener"
            >
              K{id} sounding ↗
            </a>
          ))}
          <a href="https://www.spc.noaa.gov/exper/mesoanalysis/">
            SPC mesoanalysis ↗
          </a>
          <a href="https://www.nhc.noaa.gov/">NHC ↗</a>
        </div>
      </div>
    </>
  );
}
export function History({ a }) {
  const [site, set] = useState("All"),
    [lead, setLead] = useState("All");
  const rows = (a.history || []).filter(
    (r) =>
      (site === "All" || site === r.site) &&
      (lead === "All" || +lead === r.lead),
  );
  const s = scores(rows.map((r) => [r.p, r.event]));
  return (
    <>
      <div className="row sp">
        <h2>Forecast verification</h2>
        <div className="row">
          <select value={site} onChange={(e) => set(e.target.value)}>
            <option>All</option>
            {a.SITES.map((p) => (
              <option key={p.id}>{p.id}</option>
            ))}
          </select>
          <select value={lead} onChange={(e) => setLead(e.target.value)}>
            <option value="All">All leads</option>
            {[6, 12, 18, 24, 30, 36].map((x) => (
              <option key={x} value={x}>
                {x} h
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="panel mt">
        <h3>REFS · wind ≥ 35 kt</h3>
        <p>
          {rows.length} forecast records · {s?.n || 0} paired observations
        </p>
        <p className="mute">
          Point member fraction vs. the maximum reported METAR gust or sustained
          wind within ±30 min of valid time. A 50% decision threshold is used.
          Repeated forecasts can share an observation. Sparse sampling can miss
          gusts.
        </p>
        {s ? (
          <>
            <div className="counts">
              {["bs", "bss", "POD", "FAR", "CSI"].map((k) => (
                <div key={k}>
                  {k.toUpperCase()}
                  <b>{num(s[k], 3)}</b>
                </div>
              ))}
            </div>
            <h3 className="mt">Reliability and ROC coordinates</h3>
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>Bin center / threshold</th>
                    <th>Count in bin</th>
                    <th>Observed frequency</th>
                    <th>POD</th>
                    <th>False positive rate</th>
                  </tr>
                </thead>
                <tbody>
                  {s.bins.map((bin, i) => {
                    const v = s.contingency(i / 5);
                    return (
                      <tr key={i}>
                        <td>{pct(i / 5)}</td>
                        <td>{bin.length}</td>
                        <td>
                          {bin.length
                            ? pct(
                                bin.reduce((t, r) => t + r[1], 0) / bin.length,
                              )
                            : "—"}
                        </td>
                        <td>{pct(v.POD)}</td>
                        <td>{pct(v.POFD)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p>
              BS = Brier score. BSS uses this sample’s event frequency. Dashes
              indicate undefined metrics.
            </p>
          </>
        ) : (
          <p>
            Scores will appear after forecast times pass and station
            observations are matched.
          </p>
        )}
      </div>
    </>
  );
}
export function Analog({ a }) {
  const c = useHour(a),
    q = c.q;
  const matches = (a.history || [])
    .filter(
      (r) =>
        r.site === a.S.site &&
        r.lead === 12 &&
        Date.parse(r.time + "Z") < Date.now() &&
        [r.cape, q?.cape, r.gust, q?.gust].every(Number.isFinite),
    )
    .map((r) => ({
      ...r,
      d: Math.hypot((r.cape - q.cape) / 1000, (r.gust - q.gust) / 10),
    }))
    .sort((x, y) => x.d - y.d)
    .slice(0, 5);
  return (
    <div className="panel" style={{ marginBottom: 20 }}>
      <div className="row sp">
        <h2>Local analog search</h2>
        <Picker a={a} />
      </div>
      <Clock a={a} {...c} />
      <p className="mute">
        Closest past 12-hour REFS forecasts by CAPE and surface gust, scaled by
        1,000 J/kg and 10 kt. Experimental similarity only.
      </p>
      {matches.length
        ? matches.map((r) => (
            <p key={r.time}>
              {r.time}Z · CAPE {r.cape} J/kg · gust {r.gust} kt · observed{" "}
              {r.wind ?? "—"} kt
            </p>
          ))
        : "No matching archived profiles yet."}
    </div>
  );
}
