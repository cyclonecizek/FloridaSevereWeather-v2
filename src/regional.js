import counties from "./counties.json" with { type: "json" };
import { area } from "@turf/area";
import { union } from "@turf/union";
import { intersect } from "@turf/intersect";
import { featureCollection } from "@turf/helpers";
const region = union(
  featureCollection(
    counties.filter((c) =>
      [
        "127",
        "069",
        "117",
        "095",
        "097",
        "009",
        "061",
        "093",
        "111",
        "085",
      ].includes(c.id.slice(2)),
    ),
  ),
);
export function regional(o, fc, sites, val, cigVal, point) {
  if (!fc) return null;
  try {
    let max = 0,
      cig = 0,
      polys = [];
    for (const f of fc.features) {
      if (!f.geometry) continue;
      const poly = intersect(featureCollection([region, f]));
      if (!poly) continue;
      const v = val(o, f);
      cig = Math.max(cig, cigVal(f));
      if (v > max) {
        max = v;
        polys = [];
      }
      if (v === max && v) polys.push(poly);
    }
    const covered =
      polys.length > 1 ? union(featureCollection(polys)) : polys[0];
    return {
      max,
      cig,
      cover: covered ? Math.round((100 * area(covered)) / area(region)) : 0,
      at: max
        ? sites
            .filter((s) => point(o.k, s.lon, s.lat)?.v === max)
            .map((s) => s.name)
        : [],
    };
  } catch (e) {
    console.warn("Coverage unavailable", e);
    return null;
  }
}
