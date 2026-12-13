const LV = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400],
  KT = 1.94384;
const OMV = [
  "temperature_2m",
  "dew_point_2m",
  "cape",
  "convective_inhibition",
  "lifted_index",
  "wind_speed_10m",
  "wind_direction_10m",
  "wind_gusts_10m",
  ...LV.flatMap((p) =>
    [
      "wind_speed_",
      "wind_direction_",
      "geopotential_height_",
      "temperature_",
      "relative_humidity_",
    ].map((v) => v + p + "hPa"),
  ),
];
const uv = (s, d) => {
  const r = (d * Math.PI) / 180;
  return [-s * Math.sin(r), -s * Math.cos(r)];
};
function interp(P, z, k) {
  if (z <= P[0].z) return P[0][k];
  for (let i = 1; i < P.length; i++)
    if (z <= P[i].z) {
      const a = P[i - 1],
        b = P[i],
        f = (z - a.z) / (b.z - a.z);
      if (a[k] == null || b[k] == null) return null;
      return a[k] + f * (b[k] - a[k]);
    }
  return P[P.length - 1][k];
}
function compute(H, i, elev) {
  const g = (k) => {
    const a = H[k];
    return a ? a[i] : null;
  };
  const P = [];
  const s10 = g("wind_speed_10m"),
    d10 = g("wind_direction_10m");
  if (s10 != null && d10 != null) {
    const [u0, v0] = uv(s10, d10);
    P.push({ z: 10, u: u0, v: v0, t: g("temperature_2m") });
  }
  let t7, t5, z7, z5;
  for (const p of LV) {
    const s = g("wind_speed_" + p + "hPa"),
      d = g("wind_direction_" + p + "hPa"),
      z = g("geopotential_height_" + p + "hPa"),
      t = g("temperature_" + p + "hPa");
    if (s == null || d == null || z == null) continue;
    if (p === 700) {
      t7 = t;
      z7 = z;
    }
    if (p === 500) {
      t5 = t;
      z5 = z;
    }
    const za = z - elev;
    if (za <= 30 || (P.length && za <= P[P.length - 1].z)) continue;
    const [u, v] = uv(s, d);
    const rh = g("relative_humidity_" + p + "hPa");
    P.push({ p, rh, z: za, u, v, t });
  }
  if (P.length < 5 || P[P.length - 1].z < 6000) return null;
  if (P[0].z > 10) return null;
  const W = (z) => [interp(P, z, "u"), interp(P, z, "v")];
  const mag = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const sfc = W(10),
    s6 = mag(W(6000), sfc),
    s1 = mag(W(1000), sfc),
    s3 = mag(W(3000), sfc);
  const mean = (a, b) => {
    let u = 0,
      v = 0,
      n = 0;
    for (let z = a; z <= b; z += 250) {
      const w = W(Math.max(z, 10));
      u += w[0];
      v += w[1];
      n++;
    }
    return [u / n, v / n];
  };
  const m6 = mean(0, 6000),
    lo = mean(0, 500),
    hi = mean(5500, 6000),
    sh = [hi[0] - lo[0], hi[1] - lo[1]],
    sm = Math.hypot(sh[0], sh[1]) || 1;
  const rm = [m6[0] + (7.5 * sh[1]) / sm, m6[1] - (7.5 * sh[0]) / sm];
  const srh = (top) => {
    let h = 0;
    for (let z = 10; z < top; z += 100) {
      const a = W(z),
        b = W(Math.min(z + 100, top));
      h += (b[0] - rm[0]) * (a[1] - rm[1]) - (a[0] - rm[0]) * (b[1] - rm[1]);
    }
    return h;
  };
  const srh1 = srh(1000),
    srh3 = srh(3000);
  const cape = g("cape"),
    cinr = g("convective_inhibition"),
    cin = cinr == null ? null : -Math.abs(cinr),
    T = g("temperature_2m"),
    Td = g("dew_point_2m");
  const lcl = T != null && Td != null ? Math.max(0, 125 * (T - Td)) : null;
  const clip = (x, a, b) => Math.max(a, Math.min(b, x));
  const sT = s6 < 12.5 ? 0 : Math.min(s6, 30) / 20;
  const stp =
    lcl == null || cin == null || cape == null
      ? null
      : Math.max(
          0,
          (cape / 1500) *
            clip((2000 - lcl) / 1000, 0, 1) *
            (srh1 / 150) *
            sT *
            (cin == null ? 1 : clip((200 + cin) / 150, 0, 1)),
        );
  const scp =
    cape == null
      ? null
      : Math.max(
          0,
          (cape / 1000) * (srh3 / 50) * (s6 < 10 ? 0 : Math.min(s6, 20) / 20),
        );
  let sherb = null;
  const t0 = P[0].t,
    t3 = interp(P, 3000, "t");
  if (t0 != null && t3 != null && !isNaN(t3) && t7 != null && t5 != null) {
    const lr03 = (t0 - t3) / 2.99,
      lr75 = (t7 - t5) / ((z5 - z7) / 1000);
    sherb = Math.max(0, (s3 / 26) * (lr03 / 5.2) * (lr75 / 5.6));
  }
  const gu = g("wind_gusts_10m");
  const lr03 = t0 == null || t3 == null ? null : (t0 - t3) / 2.99,
    lr75 = t7 == null || t5 == null ? null : ((t7 - t5) * 1000) / (z5 - z7);
  return {
    srh05: srh(500),
    ehi: cape == null ? null : (cape * srh1) / 160000,
    lr03,
    lr75,
    td: Td,
    cape,
    cin,
    li: g("lifted_index"),
    gust: gu == null ? null : gu * KT,
    s6: s6 * KT,
    s1: s1 * KT,
    s3: s3 * KT,
    srh1,
    srh3,
    stp,
    scp,
    sherb,
    lcl,
    rm,
    P,
  };
}
export { compute, KT, interp, OMV, uv };
