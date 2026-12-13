import React, { useState, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  makeDeck,
  getRadar,
  getRain,
  et,
  narrative,
  missing,
} from "./briefData.js";
import { BriefCanvas } from "./BriefCanvas.jsx";
import { run, save, disposeVoice, videoType } from "./briefMedia.js";
import "./briefing.css";
let dialog, root;
export function openBriefing(api) {
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.className = "briefStudio";
    dialog.setAttribute("aria-label", "Create briefing");
    document.body.append(dialog);
    root = createRoot(dialog);
  }
  dialog.showModal();
  root.render(<Studio api={api} opened={Date.now()} />);
}
function Studio({ api, opened }) {
  const [deck, set] = useState(() => makeDeck(api, api.S.site)),
    [index, select] = useState(0),
    [voice, speak] = useState("af_heart");
  const [busy, setBusy] = useState(false),
    [show, present] = useState(false),
    [message, tell] = useState(""),
    [pending, wait] = useState(2);
  const canvas = useRef(),
    controller = useRef(),
    dirty = useRef(false);
  const { slides, site } = deck,
    s = slides[index],
    enabled = slides.filter((s) => s.on);
  const change = (fields) => {
    dirty.current = true;
    set((d) => ({ ...d, ...fields }));
  };
  const patch = (fields) =>
    change({
      slides: slides.map((item) =>
        item === s
          ? {
              ...s,
              ...("title" in fields || fields.rows || fields.custom
                ? { auto: null }
                : {}),
              ...fields,
            }
          : item,
      ),
    });
  const row = (i, k, v) =>
    patch({
      rows: s.rows.map((r, j) =>
        j === i ? r.map((x, n) => (n === k ? v : x)) : r,
      ),
    });
  const move = (dir) => {
    const order = slides.slice();
    order.splice(index, 1);
    order.splice(index + dir, 0, s);
    change({ slides: order });
    select(index + dir);
  };
  const reset = (id) => {
    if (
      dirty.current &&
      !confirm("Replace this draft and your edits with a new snapshot?")
    )
      return;
    dirty.current = false;
    select(0);
    wait(2);
    tell("");
    set(makeDeck(api, id));
  };
  useEffect(() => {
    const ac = new AbortController(),
      timer = setTimeout(() => ac.abort(), 16000);
    let current = true;
    function request(fn, match, head) {
      fn(deck, ac.signal)
        .catch(() => null)
        .then((data) => {
          if (!current) return;
          set((d) => ({
            ...d,
            slides: d.slides.map((item) =>
              match(item)
                ? { ...item, ...(data || { rows: [[head, missing]] }) }
                : item,
            ),
          }));
          wait((v) => v - 1);
        });
    }
    request(getRain, (item) => item.rain, "NWS rainfall");
    request(getRadar, (item) => item.kind === "radar", "Radar loop");
    return () => {
      current = false;
      ac.abort();
      clearTimeout(timer);
    };
  }, [deck.now]);
  const stop = () => controller.current?.abort();
  useEffect(() => {
    dialog.oncancel = (e) => {
      if (busy) {
        e.preventDefault();
        stop();
      }
    };
    dialog.onclose = () => {
      stop();
      disposeVoice();
    };
  }, [busy]);
  const number = enabled.indexOf(s);
  async function play(mode) {
    if (busy) return;
    const ac = (controller.current = new AbortController());
    setBusy(true);
    tell("Preparing…");
    try {
      await run({
        canvas: canvas.current,
        deck,
        slides: mode === "Preview" ? [s] : enabled,
        voice,
        mode,
        signal: ac.signal,
        status: tell,
        stage: () => present(true),
      });
      tell(mode === "Export" ? "Video created. Check your downloads." : "");
    } catch (e) {
      tell(ac.signal.aborted ? "Stopped." : e.message);
    } finally {
      setBusy(false);
      present(false);
      controller.current = null;
    }
  }
  async function upload(files) {
    if (!files.length) return;
    if (files.length > 24 || files.some((f) => f.size > 12e6))
      return tell("Choose up to 24 images under 12 MB each.");
    setBusy(true);
    try {
      const frames = [];
      for (const file of [...files].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      )) {
        const img = await createImageBitmap(file);
        if (img.width > 1500 || img.height > 1500) {
          const scale = 1500 / Math.max(img.width, img.height);
          frames.push(
            await createImageBitmap(img, {
              resizeWidth: Math.max(1, Math.round(img.width * scale)),
              resizeHeight: Math.max(1, Math.round(img.height * scale)),
            }),
          );
          img.close();
        } else frames.push(img);
      }
      patch({
        custom: frames,
        marks: [],
        frameLabels: {},
        backup: s.backup ?? { marks: s.marks, auto: s.auto },
        original: s.original ?? s.source,
        source: "Forecaster graphic   •   Add source and valid time",
      });
      tell("Enter a source and valid time for your graphic.");
    } catch {
      tell("Use a PNG or JPEG image.");
    } finally {
      setBusy(false);
    }
  }
  const locked = busy || pending > 0;
  const flagged = (item) =>
    item.unavailable || item.rows.some((r) => r.includes(missing));
  const unavailable = slides.some((item) => item.on && flagged(item));
  const fmt = videoType()?.includes("mp4") ? "MP4" : "WebM";
  return (
    <div className={show ? "br-stage" : ""}>
      <div className="br-head">
        <div>
          <h2>Create briefing</h2>
          <small>{et(deck.now)} ET snapshot · Changes stay in this tab</small>
        </div>
        <select
          aria-label="Briefing location"
          value={site.id}
          disabled={busy}
          onChange={(e) => reset(e.target.value)}
        >
          {api.SITES.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button disabled={busy} onClick={() => reset(site.id)}>
          New snapshot
        </button>
        <button className="br-x" disabled={busy} onClick={() => dialog.close()}>
          Close
        </button>
      </div>
      <div className="br-main">
        <fieldset className="br-order" disabled={busy}>
          <div className="br-caption">Slides · {enabled.length} selected</div>
          {slides.map((item, i) => (
            <div key={i} className={i === index ? "br-chosen" : ""}>
              <input
                type="checkbox"
                aria-label={"Include " + item.section}
                checked={item.on}
                onChange={() =>
                  change({
                    slides: slides.map((v) =>
                      v === item ? { ...v, on: !v.on } : v,
                    ),
                  })
                }
              />
              <button
                aria-current={i === index ? "step" : undefined}
                onClick={() => select(i)}
              >
                {item.section}
                {flagged(item) && (
                  <span title="Missing data" style={{ color: "var(--bad)" }}>
                    {" "}
                    ⚠
                  </span>
                )}
              </button>
            </div>
          ))}
          <button disabled={index === 0} onClick={() => move(-1)}>
            ↑ Up
          </button>{" "}
          <button
            disabled={index === slides.length - 1}
            onClick={() => move(1)}
          >
            ↓ Down
          </button>
          <button
            className="br-add"
            onClick={() => {
              change({
                slides: slides.concat({
                  title: "New slide",
                  section: "Forecaster input",
                  kind: "list",
                  rows: [
                    ["", ""],
                    ["", ""],
                    ["", ""],
                  ],
                  on: true,
                  seconds: 10,
                  source: "Forecaster input",
                }),
              });
              select(slides.length);
            }}
          >
            + Add slide
          </button>
        </fieldset>
        <div className="br-preview">
          <BriefCanvas
            key={[deck.now, index, s.custom?.length || 0, opened].join("-")}
            canvas={canvas}
            deck={deck}
            s={s}
            number={number}
            total={enabled.length}
            show={show}
            opened={opened}
            busy={busy}
            patch={patch}
          />
          <div className="br-actions">
            {!busy ? (
              <>
                <select
                  aria-label="Voice"
                  value={voice}
                  onChange={(e) => speak(e.target.value)}
                >
                  <option value="af_heart">Voice · Heart</option>
                  <option value="am_michael">Voice · Michael</option>
                  <option value="">No voice</option>
                </select>
                <button disabled={locked} onClick={() => play("Preview")}>
                  Preview slide
                </button>
                <button
                  disabled={locked || !enabled.length}
                  onClick={() => play("Play")}
                >
                  ▶ Play all
                </button>
                <button
                  className="br-cta"
                  disabled={locked || !enabled.length}
                  onClick={() => play("Export")}
                >
                  Export {fmt}
                </button>
              </>
            ) : (
              <button onClick={stop}>Stop</button>
            )}
            <span role="status">
              {message ||
                (!busy && pending
                  ? "Fetching radar, fronts, cells and rainfall…"
                  : "")}
            </span>
          </div>
          <div className="br-tips">
            {unavailable && (
              <div>
                Some data is unavailable. Review flagged slides or take a new
                snapshot after feeds load.
              </div>
            )}
            {voice
              ? "Voice runs on your device. First use downloads about 115 MB. Narration sets slide length."
              : "Silent playback uses each slide’s duration."}{" "}
            Export runs in real time. Keep this tab visible.
            <button
              disabled={locked || !enabled.length}
              onClick={() =>
                save(
                  new Blob(
                    [
                      enabled
                        .map((item) => item.section + "\n" + narrative(item))
                        .join("\n\n"),
                    ],
                    { type: "text/plain" },
                  ),
                  "Weather-" + site.id + "-script.txt",
                )
              }
            >
              Download script
            </button>
            <button
              disabled={locked}
              onClick={() =>
                canvas.current.toBlob(
                  (blob) =>
                    blob &&
                    save(
                      blob,
                      "Weather-" + site.id + "-" + (index + 1) + ".png",
                    ),
                )
              }
            >
              Save slide PNG
            </button>
          </div>
        </div>
        <fieldset
          className="br-fields"
          disabled={busy || !!(pending && (s.rain || s.kind === "radar"))}
        >
          <div className="br-caption">
            Edit slide {index + 1} {!s.on && " · Excluded"}
          </div>
          <label>
            Briefing name
            <input
              value={deck.brand}
              maxLength={34}
              onChange={(e) => change({ brand: e.target.value })}
            />
          </label>
          <label>
            Section
            <input
              value={s.section}
              maxLength={42}
              onChange={(e) => patch({ section: e.target.value })}
            />
          </label>
          <label>
            Headline
            <input
              value={s.title}
              maxLength={56}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          {s.rows.map(([title, body], i) => (
            <div key={i}>
              <label>
                Key point {i + 1}
                <input
                  value={title}
                  maxLength={42}
                  onChange={(e) => row(i, 0, e.target.value)}
                />
              </label>
              <textarea
                rows="2"
                aria-label={"Detail " + (i + 1)}
                maxLength={s.kind === "list" && !s.custom ? 160 : 85}
                value={body}
                onChange={(e) => row(i, 1, e.target.value)}
              />
            </div>
          ))}
          <label>
            Source and timing
            <input
              value={s.source}
              maxLength={120}
              onChange={(e) => patch({ source: e.target.value })}
            />
          </label>
          <label>
            Narration{" "}
            {s.script != null
              ? "· custom"
              : s.auto
                ? "· suggested"
                : "· follows slide text"}
            <textarea
              rows={4}
              maxLength={630}
              value={narrative(s)}
              onChange={(e) => patch({ script: e.target.value })}
            />
          </label>
          {s.script != null && (
            <button onClick={() => patch({ script: null })}>
              Reset narration
            </button>
          )}
          {(!voice || !narrative(s).trim()) && (
            <label>
              Seconds · {s.seconds}
              <input
                type="range"
                min="2"
                max="45"
                value={s.seconds}
                onChange={(e) => patch({ seconds: +e.target.value })}
              />
            </label>
          )}
          <label>
            Graphic or loop · PNG/JPEG in filename order
            <input
              type="file"
              accept="image/png,image/jpeg"
              multiple
              onChange={(e) => {
                upload(Array.from(e.target.files));
                e.target.value = "";
              }}
            />
          </label>
          {s.custom && (
            <button
              onClick={() =>
                patch({
                  custom: null,
                  source: s.original,
                  frameLabels: {},
                  ...s.backup,
                  backup: null,
                })
              }
            >
              Restore layout
            </button>
          )}
        </fieldset>
      </div>
    </div>
  );
}
