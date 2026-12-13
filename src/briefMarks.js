const ink = "#051625",
  amber = "#ffd159",
  blue = "#43acff",
  red = "#ff5e65",
  purple = "#cc91ff";
export const frameCount = (s) => s.custom?.length || s.frames?.length || 1;
export function frameIndex(s, progress) {
  const n = frameCount(s);
  return progress >= 1
    ? n - 1
    : Math.floor(Math.max(0, progress) * n * (s.custom ? 2 : 3)) % n;
}
export function frameBox(s, i) {
  if (!s.custom) return [42, 117, 694, 492];
  const f = s.custom[i],
    k = Math.min(694 / f.width, 520 / f.height),
    w = f.width * k,
    h = f.height * k;
  return [389 - w / 2, 377 - h / 2, w, h];
}
export function marksAt(s, i) {
  const manual = (s.marks || []).filter(
    (m) => m.frame == null || m.frame === i,
  );
  if (s.custom || s.kind !== "radar") return manual;
  return [
    ...((!s.hideFronts && s.analysis?.marks) || []),
    ...((!s.hideCells && s.frames[i]?.cells) || []),
    ...manual,
  ];
}
function stroke(c, color, width = 4) {
  c.strokeStyle = ink;
  c.lineWidth = width + 3;
  c.stroke();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function front(c, kind, points, flip) {
  const boundary = kind === "TROF";
  const hues = {
    COLD: blue,
    WARM: red,
    OCFNT: purple,
    STNRY: blue,
    TROF: "#ffc072",
  };
  // Place symbols at even arc-length intervals independent of pointer speed.
  let traveled = 0,
    next = 17;
  const symbols = [];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      dx = points[i][0] - x,
      dy = points[i][1] - y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    while (next < traveled + length) {
      const part = (next - traveled) / length;
      symbols.push([x + dx * part, y + dy * part, Math.atan2(dy, dx)]);
      next += 38;
    }
    traveled += length;
  }
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (boundary) c.setLineDash([12, 10]);
  stroke(c, hues[kind], 4);
  if (boundary) {
    c.setLineDash([]);
    return;
  }
  symbols.forEach(([x, y, angle], i) => {
    const alternating = kind === "STNRY" || kind === "OCFNT";
    const round = kind === "WARM" || (alternating && i % 2);
    c.save();
    c.translate(x, y);
    c.rotate(angle + (flip ? Math.PI : 0));
    if (kind === "STNRY" && round) c.rotate(Math.PI);
    c.fillStyle = kind === "STNRY" && round ? red : hues[kind];
    c.beginPath();
    if (round) c.arc(0, 0, 10, Math.PI, 2 * Math.PI);
    else {
      c.moveTo(-11, 0);
      c.lineTo(0, -15);
      c.lineTo(11, 0);
    }
    c.closePath();
    c.lineWidth = 2;
    c.strokeStyle = ink;
    c.stroke();
    c.fill();
    if (kind === "STNRY" && round) c.fillRect(-15, -2, 30, 4);
    c.restore();
  });
}
export function drawMarks(c, s, i, occupied = []) {
  const [x, y, w, h] = frameBox(s, i);
  const marks = marksAt(s, i);
  if (!marks.length && !s.frameLabels?.[i]) return;
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  c.lineJoin = "round";
  c.lineCap = "round";

  const tagged = marks.filter((m) => m.label && m.kind === "cell");
  const label = (txt, a, b, color, size = 16) => {
    c.font = "bold " + size + "px Arial";
    c.textAlign = "center";
    c.textBaseline = "middle";
    const width = Math.min(w, Math.ceil(c.measureText(txt).width) + 15);
    const cx = Math.max(width / 2, Math.min(w - width / 2, a));
    const candidates = [
      b - 41,
      b + 41,
      b - 74,
      b + 74,
      b - 107,
      b + 107,
      b - 140,
      b + 140,
    ].filter((cy) => cy >= 14 && cy <= h - 14);
    const cy = candidates.find(
      (cy) =>
        !occupied.some(
          ([ox, oy, ow]) =>
            Math.abs(cx - ox) < (width + ow) / 2 + 3 && Math.abs(cy - oy) < 30,
        ) &&
        !tagged.some(
          ({ points: [[px, py]] }) =>
            Math.abs(cx - px * w) < width / 2 + 20 &&
            Math.abs(cy - py * h) < 36,
        ),
    );
    if (cy == null) return;
    if (Math.abs(b - cy) > 50) {
      c.beginPath();
      c.moveTo(a, b + Math.sign(cy - b) * 24);
      c.lineTo(cx, cy);
      stroke(c, color, 1.5);
    }
    occupied.push([cx, cy, width]);
    c.fillStyle = "#031421ed";
    c.fillRect(cx - width / 2, cy - 13, width, 26);
    c.fillStyle = color;
    c.fillText(txt, cx, cy, Math.max(1, width - 12));
  };
  for (const mark of marks) {
    const { kind, points, flip } = mark;
    const pts = points.map(([a, b]) => [a * w, b * h]);
    const [a, b] = pts[0],
      [u, v] = pts.at(-1);
    if (kind === "cell") {
      const r =
        pts.length > 1
          ? Math.min(110, Math.max(16, Math.hypot(u - a, v - b)))
          : 24;
      c.beginPath();
      c.arc(a, b, r, 0, 2 * Math.PI);
      stroke(c, amber, 4);
      if (mark.label) label(mark.label, a, b, amber);
    } else if (kind === "arrow") {
      const angle = Math.atan2(v - b, u - a);
      c.beginPath();
      c.moveTo(a, b);
      c.lineTo(u, v);
      for (const spread of [-0.52, 0.52]) {
        c.moveTo(u, v);
        c.lineTo(
          u - 18 * Math.cos(angle + spread),
          v - 18 * Math.sin(angle + spread),
        );
      }
      stroke(c, amber, 4);
    } else if (kind === "LOWS" || kind === "HIGHS") {
      const low = kind === "LOWS",
        symbol = low ? "L" : "H";
      c.font = "900 49px Arial";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineWidth = 6;
      c.strokeStyle = ink;
      c.strokeText(symbol, a, b);
      c.fillStyle = low ? red : blue;
      c.fillText(symbol, a, b);
      if (mark.label) label(mark.label + " mb", a, b, "white");
    } else front(c, kind, pts, flip);
  }
  const time = s.frameLabels?.[i]?.trim();
  if (time) {
    c.font = "bold 21px Arial";
    const width = Math.min(w, Math.ceil(c.measureText(time).width) + 24);
    c.fillStyle = amber;
    c.fillRect(w - width, 0, width, 36);
    c.fillStyle = ink;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(time, w - width / 2, 19, Math.max(1, width - 10));
  }
  c.restore();
}
