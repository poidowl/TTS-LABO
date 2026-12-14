import { synthBake, wasmUrl } from "./browser-synth.mjs";
import { kanaReading, makeReading, needsDictionary, normalizeInput } from "./reading.mjs";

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
  const input = el("reading");
  const editor = el("pronunciation");
  const manual = editor.value.trim();
  const source = normalizeInput(input.value);
  if (speak.disabled) return;
  resetTake();
  speak.disabled = true;
  input.readOnly = editor.readOnly = true;
  const useDictionary = !manual && needsDictionary(source);
  el("readingPanel").open = true;
  status(useDictionary ? "読み辞書を用意しています…" : "合成中…");
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error("このブラウザではWeb Audioを使えません。");
    context ??= new Audio();
    // Resume on the gesture before the first WASM fetch.
    const [, w, draft] = await Promise.all([context.resume(), loadEngine(), manual || makeReading(source)]);
    editor.value = draft;
    const text = kanaReading(draft);
    status("読みを表示しました。音声を合成中…");
    // Let the browser paint the editable reading before a long synthesis.
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const voice = el("voice")?.value || "akina_mc";
    const start = performance.now();
    take = synthBake(w, text, voice);
    const elapsed = Math.round(performance.now() - start);
    const duration = (take.samples.length / take.sr).toFixed(2);
    urls = [URL.createObjectURL(new Blob([take.wav], { type: "audio/wav" })),
      URL.createObjectURL(new Blob([take.koe], { type: "application/octet-stream" }))];
    [el("wav").href, el("koe").href] = urls;
    el("wav").download = `summit-bake-${voice}.wav`;
    el("koe").download = `summit-bake-${voice}.koe`;
    el("downloads").hidden = false;
    el("replay").disabled = false;
    status("焼き込み完了 · " + elapsed + " ms · " + duration + " 秒 · " + take.koe.length.toLocaleString() + " B .koe");
    play();
  } catch (error) {
    resetTake();
    el("readingPanel").open = true;
    status(error.message || "試聴に失敗しました。");
  } finally {
    speak.disabled = false;
    input.readOnly = editor.readOnly = false;
  }
});

el("reading").addEventListener("input", () => {
  el("pronunciation").value = "";
  resetTake();
  status("まだこの入力の音声はありません。");
});
el("pronunciation").addEventListener("input", () => {
  resetTake();
  status("読みを変更しました。もう一度ボタンを押すと、この読みで合成します。");
});
el("voice")?.addEventListener("change", () => {
  resetTake();
  status("声色を変更しました。もう一度ボタンを押すと、この声色で焼き込みます。");
});
el("stop").addEventListener("click", stop);
el("replay").addEventListener("click", async () => {
  try { await context.resume(); if (take) play(); }
  catch (error) { status(error.message || "再生できませんでした。"); }
});
