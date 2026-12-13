import React, { useEffect, useRef, useState } from "react";
import { draw } from "./briefDraw.js";
import { frameBox, frameCount } from "./briefMarks.js";
import { radarCopy } from "./briefWeather.js";
import { et } from "./briefData.js";
const tools = {
  cell: "Circle cell",
  arrow: "Arrow",
  WARM: "Warm front",
  COLD: "Cold front",
  STNRY: "Stationary",
  OCFNT: "Occluded",
  TROF: "Trough",
  LOWS: "Low",
  HIGHS: "High",
};
const isFront = (k) => ["WARM", "COLD", "STNRY", "OCFNT"].includes(k);
const distance = (p, q, w, h) =>
  Math.hypot((p[0] - q[0]) * w, (p[1] - q[1]) * h);
export function BriefCanvas({
  canvas,
  deck,
  s,
  number,
  total,
  show,
  opened,
  busy,
  patch,
}) {
  const count = frameCount(s),
    radar = !s.custom && s.kind === "radar";
  const ready =
    !!s.custom || s.kind === "map" || (radar && s.frames.length > 0);
  const [edit, setEdit] = useState(false),
    [tool, setTool] = useState("cell"),
    [all, setAll] = useState(false),
    [frame, seek] = useState(count - 1);
  const drag = useRef(null);
  const marks = s.marks || [],
    i = Math.min(frame, count - 1);
  const current = (m) => m.frame == null || m.frame === i;
  const last = marks.findLastIndex(current);
  const render = (n, draft) =>
    draw(
      canvas.current,
      deck,
      draft ? { ...s, marks: [...marks, draft] } : s,
      number,
      total,
      1,
      n,
    );
  useEffect(() => {
    if (show) return;
    drag.current = null;
    let n = edit ? i : count - 1;
    render(n);
    if (busy || edit || count < 2) return;
    const timer = setInterval(
      () => {
        if (canvas.current?.closest("dialog")?.open)
          render((n = (n + 1) % count));
      },
      Math.max(150, Math.min(580, 3600 / count)),
    );
    return () => clearInterval(timer);
  }, [deck, edit, i, show, opened, busy]);
  const point = (event, crop = false) => {
    const r = canvas.current.getBoundingClientRect(),
      [x, y, w, h] = frameBox(s, i);
    const a = (((event.clientX - r.left) * 1280) / r.width - x) / w;
    const b = (((event.clientY - r.top) * 720) / r.height - y) / h;
    if (!crop && (a < 0 || a > 1 || b < 0 || b > 1)) return null;
    return [a, b].map((v) => Math.max(0, Math.min(1, v)));
  };
  const start = (e) => {
    if (!edit || busy || e.button !== 0 || !e.isPrimary) return;
    const p = point(e);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: tool, points: [p], frame: all ? null : i };
    render(i, drag.current);
  };
  const update = (e, end = false) => {
    const m = drag.current;
    if (!m || !e.isPrimary) return;
    const p = point(e, true),
      [, , w, h] = frameBox(s, i);
    if (["cell", "arrow"].includes(m.kind)) {
      m.points = [m.points[0]];
      if (distance(p, m.points[0], w, h) > 6) m.points.push(p);
    } else if (
      !["LOWS", "HIGHS"].includes(m.kind) &&
      distance(m.points.at(-1), p, w, h) > 5
    )
      m.points.push(p);
    if (end) {
      drag.current = null;
      if (m.points.length > 1 || ["cell", "LOWS", "HIGHS"].includes(m.kind))
        patch({ marks: [...marks, m] });
      else render(i);
    } else render(i, m);
  };
  const toggle = (key) => {
    const fields = { [key]: !s[key] };
    // Preserve forecaster edits when a visual layer is turned off.
    if (s.auto != null)
      Object.assign(
        fields,
        radarCopy(
          s.frames,
          s.analysis,
          et,
          fields.hideFronts ?? s.hideFronts,
          fields.hideCells ?? s.hideCells,
        ),
      );
    patch(fields);
  };
  const toolHelp =
    tool === "cell"
      ? "Tap a cell or drag from its center to size the ring."
      : tool === "arrow"
        ? "Drag from the tail to the arrowhead."
        : ["LOWS", "HIGHS"].includes(tool)
          ? "Tap the pressure center."
          : "Trace the front across the graphic. Flip the last front to switch sides.";
  const prior = marks.filter((m) => m.frame === i - 1);
  return (
    <>
      <canvas
        className={edit && !busy ? "br-draw" : ""}
        width="1280"
        height="720"
        ref={canvas}
        aria-label={s.title}
        onPointerDown={start}
        onPointerMove={(e) => update(e)}
        onPointerUp={(e) => update(e, true)}
        onPointerCancel={() => {
          if (drag.current) {
            drag.current = null;
            render(i);
          }
        }}
      />
      {!busy && ready && (
        <div className="br-marks">
          <div className="br-toolbar">
            <button
              className="br-edit"
              aria-pressed={edit}
              onClick={() => {
                setEdit(!edit);
                if (!edit) seek(count - 1);
              }}
            >
              {edit ? "Done drawing" : "Annotate map"}
            </button>
            {radar && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={!s.hideFronts && !!s.analysis}
                    disabled={!s.analysis}
                    onChange={() => toggle("hideFronts")}
                  />{" "}
                  WPC fronts
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={
                      !s.hideCells && s.frames.some((f) => f.cells != null)
                    }
                    disabled={!s.frames.some((f) => f.cells != null)}
                    onChange={() => toggle("hideCells")}
                  />{" "}
                  NEXRAD cells
                </label>
              </>
            )}
          </div>
          {radar && (
            <div className="br-info">
              {s.analysis
                ? "WPC " +
                  et(s.analysis.at) +
                  " ET · " +
                  (s.analysis.names.join(", ") || "No features in view")
                : "WPC analysis unavailable"}{" "}
              · Cell data on {s.frames.filter((f) => f.cells != null).length}/
              {count} frames
            </div>
          )}
          {edit && (
            <>
              {count > 1 && (
                <div className="br-toolbar">
                  <button
                    disabled={!i}
                    aria-label="Previous frame"
                    onClick={() => seek(i - 1)}
                  >
                    ‹
                  </button>
                  <span>
                    {i + 1} / {count}
                    {radar ? " · " + s.frames[i].label : ""}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={count - 1}
                    aria-label="Frame"
                    value={i}
                    onChange={(e) => seek(+e.target.value)}
                  />
                  <button
                    disabled={i === count - 1}
                    aria-label="Next frame"
                    onClick={() => seek(i + 1)}
                  >
                    ›
                  </button>
                  <select
                    aria-label="Apply new marks to"
                    value={all ? "all" : "one"}
                    onChange={(e) => setAll(e.target.value === "all")}
                  >
                    <option value="one">This frame</option>
                    <option value="all">All frames</option>
                  </select>
                </div>
              )}
              <div className="br-toolbar">
                {Object.entries(tools).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setTool(key)}
                    aria-pressed={tool === key}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="br-info">
                {toolHelp}{" "}
                {count > 1 && all ? "New marks stay fixed on every frame." : ""}
              </div>
              <div className="br-toolbar">
                <button
                  disabled={last < 0}
                  onClick={() =>
                    patch({ marks: marks.filter((_, n) => n !== last) })
                  }
                >
                  Undo mark
                </button>
                <button
                  disabled={!isFront(marks[last]?.kind)}
                  onClick={() =>
                    patch({
                      marks: marks.map((m, n) =>
                        n === last ? { ...m, flip: !m.flip } : m,
                      ),
                    })
                  }
                >
                  Flip front
                </button>
                {count > 1 && (
                  <button
                    disabled={!prior.length}
                    onClick={() =>
                      patch({
                        marks: marks.concat(
                          prior.map((m) => ({ ...m, frame: i })),
                        ),
                      })
                    }
                  >
                    Copy previous marks
                  </button>
                )}
                {s.custom && (
                  <input
                    type="text"
                    aria-label="Frame time label"
                    placeholder="Valid time · e.g. 11 PM ET"
                    maxLength={28}
                    value={s.frameLabels?.[i] || ""}
                    onChange={(e) =>
                      patch({
                        frameLabels: { ...s.frameLabels, [i]: e.target.value },
                      })
                    }
                  />
                )}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
