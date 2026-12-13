import test from "node:test";
import assert from "node:assert/strict";
import { surface, cells, radarCopy } from "../src/briefWeather.js";
import { frameIndex, frameBox, marksAt } from "../src/briefMarks.js";
const bounds = [-84, 26, -78, 30];
const now = Date.parse("2026-12-13T16:00:00Z");
const bulletin =
  "ASUS02 KWBC 131200\nCODSUS\nDEC 13 2026\nVALID 121312Z\nHIGHS 1021 3400810\nLOWS 1001 2800810\nWARM 2800860\n2810770\nCOLD 2800810 2700820\nTROF 3100820 3150810\n$$";
test("WPC handles multiline crossing fronts, clips out-of-area features and chooses the newest valid analysis", () => {
  const layer = surface(
    bulletin + "\n" + bulletin.replace("121312", "121311"),
    bounds,
    now,
  );
  assert.equal(layer.at, now - 4 * 3600000);
  assert.deepEqual(layer.names, ["Low", "Warm front", "Cold front"]);
  assert.deepEqual(layer.marks[0].points, [[0.5, 0.5]]);
  assert.equal(layer.marks[0].label, "1001");
});
test("Reject old, future and low-resolution surface analyses", () => {
  for (const input of [
    bulletin.replace("121312", "121309"),
    bulletin.replace("121312", "121318"),
    bulletin.replace("ASUS02", "ASUS01"),
    "",
  ])
    assert.equal(surface(input, bounds, now), null);
});
function echo(x, peak, minutes = 0) {
  return {
    geometry: { type: "Point", coordinates: [x, 28] },
    properties: {
      valid: new Date(now - minutes * 60000).toISOString(),
      storm_id: "A1",
      nexrad: "MLB",
      max_dbz: peak,
    },
  };
}
test("Cell selection uses time, extent, reflectivity, separation and maximum count", () => {
  const data = {
    features: [
      echo(-84.1, 80),
      echo(-81, 55),
      echo(-81.01, 57),
      echo(-83, 56, 7),
      echo(-82, 34),
      echo(-79, 43),
      echo(-83, 40),
      echo(-80, 35),
    ],
  };
  assert.deepEqual(
    cells(data, bounds, now).map((c) => c.peak),
    [57, 43, 40],
  );
  assert.equal(cells({}, bounds, now), null);
  assert.deepEqual(cells({ features: [] }, bounds, now), []);
});
test("Narration excludes hidden layers and missing reports never imply an all clear", () => {
  const frames = [{ cells: cells({ features: [echo(-81, 50)] }, bounds, now) }];
  const layer = surface(bulletin, bounds, now);
  assert.match(radarCopy(frames, layer, String).auto, /50 D B Z/);
  assert.doesNotMatch(
    radarCopy(frames, layer, String, true, true).auto,
    /front|D B Z/,
  );
  assert.match(
    radarCopy([{ cells: null }], null, String).rows[1][1],
    /unavailable/,
  );
});
test("Manual marks match frame timing, and observed layers stay off uploaded graphics", () => {
  const s = {
    kind: "radar",
    frames: [{ cells: ["observed"] }, { cells: [] }],
    marks: [{ frame: null }, { frame: 1 }],
    analysis: { marks: ["front"] },
  };
  assert.deepEqual(marksAt(s, 0), ["front", "observed", { frame: null }]);
  s.custom = [
    { width: 400, height: 400 },
    { width: 400, height: 400 },
  ];
  assert.deepEqual(frameBox(s, 0), [129, 117, 520, 520]);
  assert.deepEqual(marksAt(s, 0), [{ frame: null }]);
  assert.deepEqual(marksAt(s, 1), s.marks);
  assert.deepEqual(
    [0, 0.3, 0.5, 0.8, 1].map((t) => frameIndex(s, t)),
    [0, 1, 0, 1, 1],
  );
});
