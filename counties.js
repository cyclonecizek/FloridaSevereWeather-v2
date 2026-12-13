import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";
const us = JSON.parse(readFileSync("node_modules/us-atlas/counties-10m.json"));
const counties = feature(us, us.objects.counties).features.filter((f) =>
  f.id.startsWith("12"),
);
writeFileSync("src/counties.json", JSON.stringify(counties));
