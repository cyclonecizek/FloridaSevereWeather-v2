export function setupMap(map, L, $, store, counties, refresh) {
  const borders = L.geoJSON(counties, {
    interactive: false,
    style: { weight: 1, color: "#91aacc", fill: false },
  });
  $("#county").onchange = (e) =>
    e.target.checked ? borders.addTo(map) : map.removeLayer(borders);
  $("#areaOnly").onchange = () => $("#convOnly").onchange();
  $("#frames").onchange = refresh;
  $("#opacity").oninput = () => $("#lRadar").onchange({ target: $("#lRadar") });
  $("#full").onclick = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : $("#mapwrap").requestFullscreen?.();
  document.addEventListener("fullscreenchange", () =>
    setTimeout(() => map.invalidateSize(), 100),
  );
  let path = L.polyline([], { color: "#ffa330" }).addTo(map);
  $("#measure").onchange = () => {
    path.setLatLngs([]);
    $("#distance").textContent = $("#measure").checked
      ? "Select two points on the map"
      : "";
  };
  map.on("click", ({ latlng }) => {
    if (!$("#measure").checked) return;
    if (path.getLatLngs().length === 2) path.setLatLngs([]);
    path.addLatLng(latlng);
    const [a, b] = path.getLatLngs();
    $("#distance").textContent = b
      ? (a.distanceTo(b) / 1852).toFixed(1) +
        " NM · " +
        (a.distanceTo(b) / 1000).toFixed(1) +
        " km"
      : "Choose end point";
  });
  const ids = [
    "lRadar",
    "lWarn",
    "lMD",
    "lLSR",
    "lSites",
    "county",
    "observations",
    "lOutlook",
    "lBase",
    "frames",
    "opacity",
    "lProd",
    "areaOnly",
    "convOnly",
  ];
  $("#save").onclick = () => {
    store.set(
      "v2.map",
      JSON.stringify([
        map.getCenter(),
        map.getZoom(),
        ids.map((id) => {
          const el = $("#" + id);
          return el.type === "checkbox" ? el.checked : el.value;
        }),
      ]),
    );
    $("#distance").textContent = "Map view saved";
  };
  $("#restore").onclick = () => {
    const v = JSON.parse(store.get("v2.map", "null"));
    if (!v) {
      $("#distance").textContent = "No saved view yet";
      return;
    }
    map.setView(v[0], v[1]);
    ids.forEach((id, i) => {
      const el = $("#" + id);
      el[el.type === "checkbox" ? "checked" : "value"] = v[2][i];
      if (id !== "frames") el.dispatchEvent(new Event("change"));
    });
  };
}

export function observations(map, L, $, get, feed, esc) {
  const points = L.layerGroup().addTo(map);
  const toggle = $("#observations");
  let generation = 0;
  async function reload() {
    const id = ++generation;
    points.clearLayers();
    if (!toggle.checked) return;
    try {
      const { features } = await get(
        "https://mesonet.agron.iastate.edu/geojson/network_obs.php?network=FL_ASOS",
      );
      if (id !== generation) return;
      for (const f of features) {
        const p = f.properties;
        if (
          !f.geometry ||
          !(Math.abs(Date.now() - Date.parse(p.utc_valid)) < 90 * 60000)
        )
          continue;
        const [x, y] = f.geometry.coordinates;
        L.circleMarker([y, x], {
          radius: 5,
          weight: 1,
          color: "#cefaff",
          fillColor: "#087c8e",
          fillOpacity: 0.95,
        })
          .bindTooltip(
            esc(p.station) +
              " · " +
              (p.tmpf ?? "—") +
              "/" +
              (p.dwpf ?? "—") +
              " °F<br>" +
              esc(p.drct) +
              "° " +
              esc(p.sknt) +
              " kt · " +
              esc(p.utc_valid),
            { permanent: map.getZoom() >= 9, direction: "top" },
          )
          .addTo(points);
      }
      feed(
        "ASOS",
        !!points.getLayers().length,
        points.getLayers().length + " reports within 90 min",
      );
    } catch (e) {
      feed("ASOS", false, e.message);
    }
  }
  toggle.onchange = reload;
  setInterval(reload, 300000);
}
