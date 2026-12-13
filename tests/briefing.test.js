import test from "node:test";
import assert from "node:assert/strict";
import {
  outlook,
  makeDeck,
  narrative,
  rainfall,
  missing,
} from "../src/briefData.js";
const now = Date.parse("2026-12-13T15:00:00Z");
const site = { name: "Test site", lat: 28.5, lon: -80.5, id: "TEST" };
const layer = {
  geometry: { type: "Polygon" },
  properties: {
    valid: "202612131300",
    expire: "202612141200",
    issue: "202612131235",
  },
};
function setup() {
  return {
    S: {
      ol: { d1cat: { features: [layer] } },
      model: {
        TEST: {
          h: [
            { t: new Date(now), gust: null },
            { t: new Date(now + 3600000), gust: 26 },
          ],
        },
      },
    },
    SITES: [site],
    CAT: [null, {}, {}, { n: "Slight" }],
    OL: [{ k: "d1cat", t: "cat" }],
    pp: (f, k) => f.properties[k],
    atPoint: () => ({ v: 3 }),
    fval: () => 3,
    mName: () => "HRRR",
    feeds: {},
    notes: () => "",
  };
}
test("Expired, incomplete and missing outlooks stay unavailable", () => {
  const a = setup();
  assert.equal(outlook(a, "d1cat", site, now).v, 3);
  assert.equal(
    outlook(a, "d1cat", site, Date.parse("2026-12-14T12:00:00Z")),
    null,
  );
  a.S.ol.d1cat.features.push({ geometry: {}, properties: {} });
  assert.equal(outlook(a, "d1cat", site, now), null);
  assert.equal(outlook(a, "d3cat", site, now), null);
});
test("Briefing is a snapshot, omits unconfirmed plans and distinguishes missing feed from zero", () => {
  const a = setup(),
    deck = makeDeck(a, "TEST", now);
  const [first] = deck.slides;
  a.S.ol = {};
  assert.match(narrative(first), /slight/);
  assert.equal(first.rows[1][1], missing);
  assert.equal(deck.slides.find((s) => s.unit === "kt").bars.length, 1);
  assert.equal(deck.slides.at(-1).on, false);
  assert.match(
    deck.slides.find((s) => s.section.includes("Regional snapshot")).title,
    /unavailable/,
  );
  assert.equal(narrative({ ...first, script: "" }), "");
});
test("Forecast totals ignore ongoing intervals, exclude gaps and convert millimeters to inches", () => {
  const grid = {
    updateTime: new Date(now).toISOString(),
    quantitativePrecipitation: {
      uom: "wmoUnit:mm",
      values: ["12", "18", "00", "06", "12"].map((h, i) => ({
        validTime:
          "2026-12-" + (i < 2 ? "13" : "14") + "T" + h + ":00:00Z/PT6H",
        value: i === 3 ? null : 25.4,
      })),
    },
  };
  const forecast = rainfall(grid, now);
  assert.equal(forecast.bars.length, 2);
  assert.equal(forecast.rows[0][1], "2.00 inches in 12 hours");
  grid.quantitativePrecipitation.uom = "unknown";
  assert.equal(rainfall(grid, now), null);
});
