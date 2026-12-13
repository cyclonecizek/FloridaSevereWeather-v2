import { drawMarks, frameBox, frameIndex } from "./briefMarks.js";
import { et, missing } from "./briefData.js";
const white = "#edf6ff",
  gold = "#ffc65c",
  cyan = "#5ae0f3",
  mute = "#adc5d7",
  line = "#294457",
  night = "#061624";
const pad = (n) => String(n).padStart(2, "0");
export function draw(
  canvas,
  deck,
  s,
  index,
  total,
  progress = 1,
  frameNo = frameIndex(s, progress),
) {
  const c = canvas.getContext("2d");
  function rect(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function dot(x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function text(
    str,
    x,
    y,
    size,
    color = white,
    width = 1200,
    bold = false,
    align = "left",
  ) {
    c.font = (bold ? "600 " : "400 ") + size + "px Arial, sans-serif";
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = "middle";
    c.fillText(str, x, y, width);
  }
  function wrap(str, x, y, width, size, max, color = white, bold = false) {
    c.font = (bold ? "600 " : "400 ") + size + "px Arial, sans-serif";
    let lines = [""];
    for (let word of str.split(/\s+/)) {
      let last = lines.at(-1);
      if (last && c.measureText(last + " " + word).width > width)
        lines.push(word);
      else lines[lines.length - 1] = (last + " " + word).trim();
    }
    if (lines.length > max && size > 18)
      return wrap(str, x, y, width, size - 1, max, color, bold);
    lines
      .slice(0, max)
      .forEach((l, i) =>
        text(
          l + (i === max - 1 && lines.length > max ? "…" : ""),
          x,
          y + i * size * 1.18,
          size,
          color,
          width,
          bold,
        ),
      );
  }
  const { site, CAT, days } = deck;
  const mapLabels = [];
  function map(x, y, w, h, d, radar = false) {
    const [west, south, east, north] = deck.bounds;
    const X = (lon) => x + (w * (lon - west)) / (east - west),
      Y = (lat) => y + (h * (north - lat)) / (north - south);
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    rect(x, y, w, h, "#0a263a");
    function shape(g, fill, edge, alpha = 1) {
      if (!g || !["Polygon", "MultiPolygon"].includes(g.type)) return;
      const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      c.globalAlpha = alpha;
      for (const poly of polys) {
        c.beginPath();
        for (const ring of poly) {
          ring.forEach(([lon, lat], i) =>
            i ? c.lineTo(X(lon), Y(lat)) : c.moveTo(X(lon), Y(lat)),
          );
          c.closePath();
        }
        if (fill) {
          c.fillStyle = fill;
          c.fill("evenodd");
        }
        if (edge) {
          c.strokeStyle = edge;
          c.lineWidth = 1;
          c.stroke();
        }
      }
      c.globalAlpha = 1;
    }
    for (const county of deck.counties)
      shape(county.geometry, "#233e50", "#557083");
    for (const p of d?.polys || [])
      if (CAT[p.v]) shape(p.geometry, CAT[p.v].c, CAT[p.v].c, 0.73);
    const frame = radar && s.frames[frameNo];
    if (frame) c.drawImage(frame.img, x, y, w, h);
    const sx = X(site.lon),
      sy = Y(site.lat);
    const label = (str, lx, ly, sz, color = white) => {
      c.font = "600 " + sz + "px Arial";
      c.lineWidth = 4;
      c.strokeStyle = night;
      c.textAlign = "left";
      c.textBaseline = "middle";
      const width = c.measureText(str).width;
      mapLabels.push([lx - x + width / 2, ly - y, width]);
      c.strokeText(str, lx, ly);
      text(str, lx, ly, sz, color, 200, true);
    };
    const coast = w > 500 && ["TTS", "COF", "XMR"].includes(site.id);
    if (w > 500) {
      for (const [name, lon, lat] of [
        ["Tampa", -82.46, 27.95],
        ["Orlando", -81.38, 28.54],
        ["Daytona Beach", -81.02, 29.21],
        ["Fort Pierce", -80.37, 27.45],
        ["Miami", -80.19, 25.76],
        ["Gainesville", -82.32, 29.65],
      ]) {
        const lx = X(lon),
          ly = Y(lat);
        if (
          (coast &&
            ["Orlando", "Daytona Beach", "Fort Pierce"].includes(name)) ||
          ly < y + 70 ||
          ly > y + h - 26 ||
          lx < x + 15 ||
          lx > x + w - 125 ||
          (Math.abs(ly - sy) < 45 &&
            (lx < sx ? Math.abs(lx - sx) < 110 : lx - sx < 240))
        )
          continue;
        dot(lx, ly, 4, white);
        label(name, lx + 6, ly, 16);
      }
      if (coast) {
        for (const [id, short, dy] of [
          ["TTS", "Kennedy", -52],
          ["XMR", "Cape Canaveral", 0],
          ["COF", "Patrick", 52],
        ]) {
          const p = deck.sites.find((p) => p.id === id);
          const px = X(p.lon),
            py = Y(p.lat),
            tx = X(-80.05),
            ty = Y(28.49) + dy;
          c.beginPath();
          c.moveTo(px, py);
          c.lineTo(tx - 6, ty);
          c.strokeStyle = night;
          c.lineWidth = 4;
          c.stroke();
          c.strokeStyle = white;
          c.lineWidth = 1.5;
          c.stroke();
          dot(px, py, 6, night);
          dot(px, py, 3, white);
          label(short, tx, ty, 18, id === site.id ? gold : white);
        }
        label("Orlando", X(-81.38) - 68, Y(28.54), 16);
        dot(X(-81.38), Y(28.54), 4, white);
      }
    }
    dot(sx, sy, 10, night);
    dot(sx, sy, 8, white);
    dot(sx, sy, 5, coast ? "#d67d05" : "#0d80a3");
    if (!coast)
      label(w > 500 ? site.name : site.id, sx + 16, sy, w > 500 ? 19 : 16);
    c.restore();
    if (!d && !frame) {
      rect(x, y + h * 0.69, w, 44, "#061624ee");
      text(
        missing,
        x + w / 2,
        y + h * 0.69 + 22,
        20,
        gold,
        w - 20,
        true,
        "center",
      );
    }
    if (w > 500) {
      if (radar) {
        const stamp =
          s.analysis && !s.hideFronts ? "WPC " + et(s.analysis.at) + " ET" : "";
        text(
          "OBSERVED   /   " + (frame?.label || "NO FRAMES"),
          x,
          y + h + 27,
          18,
          cyan,
          255,
          true,
        );
        text(stamp, x + 260, y + h + 27, 16, mute, 230);
        text(
          s.hideCells
            ? ""
            : frame?.cells == null
              ? "Cells unavailable"
              : frame.cells.length
                ? "NEXRAD · ≥35 dBZ"
                : "No cells selected",
          x + w,
          y + h + 27,
          16,
          gold,
          196,
          true,
          "right",
        );
        return;
      }
      const t =
        "SPC    /    DAY " +
        (s.day + 1) +
        (d ? "    /    " + et(d.start, "date").toUpperCase() : "");
      rect(x + 14, y + 14, 315, 38, night);
      text(t, x + 28, y + 34, 18, cyan, 287, true);
      CAT.slice(1).forEach((cat, i) => {
        rect(x + i * 116, y + h + 18, 14, 14, cat.c);
        text(cat.a, x + i * 116 + 22, y + h + 26, 17, mute, 88, true);
      });
    }
  }
  function chart() {
    const { bars, unit } = s,
      max = Math.max(...bars.map((b) => b.value), unit === "kt" ? 10 : 0.1);
    rect(42, 118, 698, 488, "#102a3c");
    text(
      unit === "kt" ? "GUSTS   /   KT" : "RAIN   /   INCHES PER 6 HOURS",
      66,
      151,
      18,
      cyan,
      600,
      true,
    );
    if (!bars.length) {
      text(missing, 390, 350, 29, gold, 600, true, "center");
      return;
    }
    const get = (v) => (unit === "kt" ? Math.round(v) : v.toFixed(2));
    const step = 620 / (s.rain ? bars.length : 24);
    for (let j = 0; j <= 4; j++) {
      const y = 525 - j * 76;
      rect(99, y, 620, 1, "#425b6d");
      text(get((j * max) / 4), 90, y, 16, mute, 44, false, "right");
    }
    bars.forEach(({ value, t }, i) => {
      const pos = s.rain ? i : Math.round((t - bars[0].t) / 3600000),
        x = 99 + step * (pos + 0.5);
      const height =
        Math.max(2, (value / max) * 304) * Math.min(1, progress * 5);
      rect(
        x - step * 0.35,
        525 - height,
        step * 0.7,
        height,
        value === max ? gold : cyan,
      );
      if (s.rain || pos % 4 === 0 || bars.length < 5) {
        text(
          et(t, "time").replace(":00", ""),
          x,
          548,
          15,
          white,
          70,
          false,
          "center",
        );
        text(
          et(t, "date").split(",")[0],
          x,
          570,
          15,
          mute,
          65,
          false,
          "center",
        );
      }
      if (s.rain || value === max)
        text(get(value), x, 506 - height, 17, white, step, true, "center");
    });
  }
  rect(0, 0, 1280, 720, night);
  c.save();
  c.translate(66, 50);
  c.strokeStyle = cyan;
  c.lineWidth = 2;
  for (const r of [11, 23]) {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(17, -17);
  c.stroke();
  dot(0, 0, 4, gold);
  c.restore();
  text(deck.brand.toUpperCase(), 105, 39, 19, cyan, 325, true);
  text("WEATHER BRIEFING", 105, 63, 16, mute, 300, true);
  text(
    et(deck.now, "date").toUpperCase() +
      "   /   " +
      new Date(deck.now).toLocaleString("en-US", {
        timeZone: "America/New_York",
        year: "numeric",
      }),
    640,
    52,
    29,
    white,
    393,
    true,
    "center",
  );
  text(site.name, 1235, 38, 20, white, 360, true, "right");
  text(
    "SNAPSHOT   /   " + et(deck.now, "time") + " ET",
    1235,
    65,
    16,
    cyan,
    380,
    true,
    "right",
  );
  rect(42, 94, 1195, 2, line);
  if (s.kind === "compare" && !s.custom) {
    text(s.section.toUpperCase(), 43, 131, 18, cyan, 1150, true);
    text(s.title, 43, 179, 40, white, 1160, true);
    days.forEach((d, i) => {
      const x = 42 + 405 * i;
      map(x, 222, 383, 300, d);
      text(s.rows[i][0], x, 564, 23, white, 375, true);
      text(s.rows[i][1], x, 603, 23, CAT[d?.v]?.c || mute, 375, true);
    });
  } else if (s.kind === "list" && !s.custom) {
    text(s.section.toUpperCase(), 48, 147, 20, cyan, 1140, true);
    text(s.title, 48, 205, 44, white, 1180, true);
    s.rows.forEach(([head, body], i) => {
      const y = 282 + 118 * i;
      rect(48, y - 26, 1184, 2, line);
      text(pad(i + 1), 50, y + 20, 26, gold, 60, true);
      text(head, 122, y + 20, 26, cyan, 342, true);
      wrap(body, 500, y, 726, 25, 4);
    });
  } else {
    if (s.custom) {
      rect(42, 117, 694, 520, "#102a3c");
      c.drawImage(s.custom[frameNo], ...frameBox(s, frameNo));
    } else if (s.kind === "chart") chart();
    else map(42, 117, 694, 492, days[s.day], s.kind === "radar");
    drawMarks(c, s, frameNo, mapLabels);
    text(s.section.toUpperCase(), 775, 139, 20, cyan, 460, true);
    wrap(s.title, 775, 198, 461, 41, 2, white, true);
    if (s.subtitle) text(s.subtitle, 775, 289, 21, mute, 457);
    s.rows.forEach(([head, body], i) => {
      const y = 320 + i * 110;
      rect(775, y, 460, 1.5, line);
      text(head, 775, y + 26, 25, gold, 458, true);
      wrap(body, 775, y + 59, 456, 23, 2);
    });
  }
  rect(42, 665, 1195, 2, line);
  text(s.source, 43, 692, 17, mute, 922);
  text("EXPERIMENTAL", 1120, 692, 15, mute, 140, true, "right");
  text(
    index < 0 ? "DRAFT" : pad(index + 1) + "  /  " + pad(total),
    1236,
    692,
    17,
    cyan,
    100,
    true,
    "right",
  );
}
