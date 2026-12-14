import { kanaReading, synthBake, wasmUrl } from "./browser-synth.mjs";

const el = id => document.getElementById(id);
let engine, context, playing, take, urls = [];
const status = text => { el("status").textContent = text; };

function loadEngine() {
  engine ??= fetch(wasmUrl).then(response => {
    if (!response.ok) throw new Error("合成器を読み込めませんでした。");
    return response.arrayBuffer();
  }).then(bytes => WebAssembly.instantiate(bytes, {})).then(({ instance }) => instance.exports)
    .catch(error => { engine = undefined; throw error; });
  return engine;
}

function stop() {
  if (playing) {
    const source = playing;
    playing = undefined;
    source.stop();
    source.disconnect();
  }
  el("stop").disabled = true;
}

function resetTake() {
  stop();
  take = undefined;
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
  for (const id of ["wav", "koe"]) el(id).removeAttribute("href");
  el("downloads").hidden = true;
  el("replay").disabled = true;
}

function play() {
  stop();
  const buffer = context.createBuffer(1, take.samples.length, take.sr);
  buffer.getChannelData(0).set(take.samples);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.onended = () => {
    if (playing === source) {
      playing = undefined;
      source.disconnect();
      el("stop").disabled = true;
    }
  };
  source.start();
  playing = source;
  el("stop").disabled = false;
}

el("audition").addEventListener("submit", async event => {
  event.preventDefault();
  const speak = el("speak");
  const reading = el("reading");
  if (speak.disabled) return;
  resetTake();
  let text;
  try { text = kanaReading(reading.value); }
  catch (error) { status(error.message); reading.focus(); return; }
  speak.disabled = true;
  reading.readOnly = true;
  status("合成中…");
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error("このブラウザではWeb Audioを使えません。");
    context ??= new Audio();
    // Resume on the gesture before the first WASM fetch.
    const [, w] = await Promise.all([context.resume(), loadEngine()]);
    const start = performance.now();
    take = synthBake(w, text);
    const elapsed = Math.round(performance.now() - start);
    const duration = (take.samples.length / take.sr).toFixed(2);
    urls = [URL.createObjectURL(new Blob([take.wav], { type: "audio/wav" })),
      URL.createObjectURL(new Blob([take.koe], { type: "application/octet-stream" }))];
    [el("wav").href, el("koe").href] = urls;
    el("downloads").hidden = false;
    el("replay").disabled = false;
    status("焼き込み完了 · " + elapsed + " ms · " + duration + " 秒 · " + take.koe.length.toLocaleString() + " B .koe");
    play();
  } catch (error) {
    resetTake();
    status(error.message || "試聴に失敗しました。");
  } finally {
    speak.disabled = false;
    reading.readOnly = false;
  }
});

el("reading").addEventListener("input", () => { resetTake(); status("まだこの入力の音声はありません。"); });
el("stop").addEventListener("click", stop);
el("replay").addEventListener("click", async () => {
  try { await context.resume(); if (take) play(); }
  catch (error) { status(error.message || "再生できませんでした。"); }
});
