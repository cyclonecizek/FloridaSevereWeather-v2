import { narrative } from "./briefData.js";
import { draw } from "./briefDraw.js";
let worker;
const cache = new Map();
export function disposeVoice() {
  worker?.terminate();
  worker = null;
  cache.clear();
}
function synthesize(text, voice, signal) {
  const key = voice + text;
  if (cache.has(key)) return cache.get(key);
  return new Promise((resolve, reject) => {
    const cancel = () => {
      disposeVoice();
      reject(
        new Error(
          "Narration unavailable. Check your connection or choose No voice.",
        ),
      );
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker ??= new Worker(new URL("./voice.worker.js", import.meta.url), {
      type: "module",
    });
    worker.onerror = cancel;
    worker.onmessage = ({ data }) => {
      signal.removeEventListener("abort", cancel);
      if (data.failed) return cancel();
      if (cache.size >= 48) cache.delete(cache.keys().next().value);
      cache.set(key, data);
      resolve(data);
    };
    worker.postMessage({ text, voice });
  });
}
async function read(ctx, s, voice, signal) {
  const str = narrative(s)
    .trim()
    .replace(/\bSPC\b/g, "S P C")
    .replace(/\bNWS\b/g, "National Weather Service")
    .replace(/\bkt\b/g, "knots")
    .replace(/\bET\b/g, "Eastern time")
    .replace(/\bHRRR\b/g, "High Resolution Rapid Refresh")
    .replace(/\bSFS\b/g, "Space Force Station")
    .replace(/\bSFB\b/g, "Space Force Base")
    .replace(/ · /g, ", ")
    .replace(/\s+\/\s+/g, ", ");
  if (!str) return;
  const parts = [];
  for (const word of str.match(/\S{1,220}/g)) {
    if (!parts.length || parts.at(-1).length + word.length > 235)
      parts.push(word);
    else parts[parts.length - 1] += " " + word;
  }
  const chunks = [];
  for (const part of parts) {
    signal.throwIfAborted();
    const data = await synthesize(part, voice, signal);
    chunks.push(data);
  }
  const rate = chunks[0].sampling_rate;
  const buffer = ctx.createBuffer(
    1,
    chunks.reduce((n, v) => n + v.audio.length, 0),
    rate,
  );
  let offset = 0;
  for (const { audio } of chunks) {
    buffer.copyToChannel(audio, 0);
    offset += audio.length;
  }
  return buffer;
}
export function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function videoType() {
  return [
    "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/mp4",
    "video/webm",
  ].find((t) => window.MediaRecorder?.isTypeSupported(t));
}
export async function run({
  canvas,
  deck,
  slides,
  voice,
  mode,
  signal,
  status,
  stage,
}) {
  const video = mode === "Export",
    ctx = voice ? new AudioContext() : null;
  const buffers = [],
    stream = video ? new MediaStream() : null,
    parts = [];
  let recorder, recordError;
  try {
    if (ctx) await ctx.resume();
    for (const [i, s] of slides.entries()) {
      signal.throwIfAborted();
      if (voice) {
        status(
          "Creating narration " +
            (i + 1) +
            " / " +
            slides.length +
            " · First use downloads the voice model",
        );
        buffers.push(await read(ctx, s, voice, signal));
      }
    }
    signal.throwIfAborted();
    stage();
    const dest =
      ctx && (video ? ctx.createMediaStreamDestination() : ctx.destination);
    draw(canvas, deck, slides[0], 0, slides.length, 0);
    if (video) {
      const mimeType = videoType();
      if (!mimeType || !canvas.captureStream)
        throw Error(
          "Video export is unavailable in this browser. Try desktop Chrome.",
        );
      stream.addTrack(canvas.captureStream(24).getVideoTracks()[0]);
      if (dest) stream.addTrack(dest.stream.getAudioTracks()[0]);
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 4500000,
      });
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.onerror = () =>
        (recordError = new Error(
          "Recording failed. Try a shorter video or another browser.",
        ));
      recorder.start(1000);
    }
    for (const [i, s] of slides.entries()) {
      signal.throwIfAborted();
      const audio = buffers[i],
        duration = audio ? audio.duration + 0.75 : s.seconds;
      if (audio) {
        const src = ctx.createBufferSource();
        src.buffer = audio;
        src.connect(dest);
        src.start(ctx.currentTime + 0.2);
      }
      const start = performance.now();
      let done = 0;
      do {
        signal.throwIfAborted();
        if (recordError) throw recordError;
        if (video && document.hidden)
          throw Error(
            "Export interrupted. Keep the briefing tab visible while recording.",
          );
        const t = (performance.now() - start) / 1000;
        done = Math.min(1, t / duration);
        draw(canvas, deck, s, i, slides.length, done);
        status(
          mode +
            " · " +
            (i + 1) +
            " / " +
            slides.length +
            " · " +
            Math.max(0, Math.ceil(duration - t)) +
            "s",
        );
        await new Promise((resolve) => setTimeout(resolve, 65));
      } while (done < 1);
    }
    if (recorder) {
      await new Promise((resolve) => {
        recorder.onstop = resolve;
        recorder.stop();
      });
      signal.throwIfAborted();
      if (!parts.length || recordError)
        throw Error("No video recorded. Try desktop Chrome.");
      const type = recorder.mimeType.split(";")[0];
      save(
        new Blob(parts, { type }),
        "Weather-" + deck.site.id + "-" + deck.now + "." + type.split("/")[1],
      );
    }
  } finally {
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    if (ctx) await ctx.close();
  }
}
