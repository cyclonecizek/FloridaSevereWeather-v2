import { KokoroTTS } from "kokoro-js";
let engine;
self.onmessage = async ({ data: { text, voice } }) => {
  try {
    engine ??= await KokoroTTS.from_pretrained(
      "onnx-community/Kokoro-82M-v1.0-ONNX",
      { device: "wasm", dtype: "q8" },
    );
    const { audio, sampling_rate } = await engine.generate(text, {
      voice,
      speed: 1.03,
    });
    self.postMessage({ audio, sampling_rate }, [audio.buffer]);
  } catch (err) {
    console.warn("Voice generation unavailable", err.message);
    self.postMessage({ failed: true });
  }
};
