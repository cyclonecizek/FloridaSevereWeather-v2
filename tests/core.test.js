import test from "node:test";
import assert from "node:assert/strict";
import { compute } from "../src/met.js";
import { scores, fraction } from "../src/stats.js";
function sample() {
  const h = {
    temperature_2m: [24],
    dew_point_2m: [22],
    wind_speed_10m: [5],
    wind_direction_10m: [160],
    cape: [2000],
    convective_inhibition: [-25],
  };
  for (const [p, z] of [
    [1000, 120],
    [925, 750],
    [850, 1500],
    [700, 3000],
    [500, 5800],
    [400, 7100],
  ]) {
    for (const [k, v] of Object.entries({
      geopotential_height: z,
      wind_speed: z / 250 + 5,
      wind_direction: 160 + z / 65,
      temperature: 24 - z / 155,
    }))
      h[k + "_" + p + "hPa"] = [v];
  }
  return h;
}
test("6 km must lie inside the wind profile", () => {
  const h = sample();
  assert.ok(compute(h, 0, 0).s6 > 30);
  delete h.wind_speed_400hPa;
  assert.equal(compute(h, 0, 0), null);
});
test("missing moisture or CIN suppresses STP", () => {
  assert.ok(compute(sample(), 0, 0).stp > 0);
  for (const k of ["dew_point_2m", "convective_inhibition"]) {
    const h = sample();
    delete h[k];
    assert.equal(compute(h, 0, 0).stp, null);
  }
});
test("signed SRH is retained", () => {
  const h = sample();
  for (const k of Object.keys(h))
    if (k.startsWith("wind_direction")) h[k] = [0];
  h.wind_speed_10m = [10];
  h.wind_speed_925hPa = [1];
  h.wind_speed_1000hPa = [7];
  assert.ok(compute(h, 0, 0).srh1 < 0);
});
test("missing members are excluded", () => {
  assert.deepEqual(fraction([0, 1, null, undefined], 1), { p: 0.5, n: 2 });
  assert.equal(fraction([], 10).p, null);
});
test("verified scores exclude unpaired forecasts", () => {
  const r = scores([
    [1, 1],
    [0, 0],
    [1, undefined],
    [0.7, null],
  ]);
  assert.equal(r.n, 2);
  assert.equal(r.bs, 0);
  assert.equal(r.bss, 1);
  assert.equal(r.CSI, 1);
  assert.equal(scores([[0, 0]]).POD, null);
  assert.equal(scores([]), null);
});

import { compareIssues } from "../src/trends.js";
test("SPC changes only retain the latest two unique issues per valid period", () => {
  let cache = [];
  for (const issue of [1, 3, 2, 3])
    cache = compareIssues(cache, { issue, key: "d1cat", until: 5 }, 4);
  assert.deepEqual(
    cache.map((r) => r.issue),
    [3, 2],
  );
  assert.equal(
    compareIssues(cache, { issue: 6, key: "d1cat", until: 10 }, 7).length,
    1,
  );
});
