import { blendScenes, perform } from "./perform.mjs";
import { encodeWav } from "../../../src/wav.mjs";

const get = id => document.getElementById(id);
const roles = [
  ["daily", "🍎 いつもどおり", "いつもの時間に帰ってきた。", "#116c65"],
  ["reunion", "🦍 再会", "もう会えないと思っていた人が、目の前に。", "#ac4229"],
  ["suspicion", "🎺 問いかけ", "こんな時間まで、どこにいたの？", "#7043a4"],
  ["sleepy", "🐼 寝ぼけて", "うとうとしていたら、鍵の音がした。", "#325d9b"],
];
const lines = { ja: "おかえり", en: "Welcome home." };
let lang = "ja", batch = [], custom, context, active, token = 0, timer;
for (const id of ["from","to"]) {
  for (const [scene,label] of roles) get(id).add(new Option(label, scene));
}
get("from").value = "reunion";
get("to").value = "sleepy";
const input = get("line"), status = get("status");
function stop() {
  token++;
  if (active) {
    active.onended = null;
    active.stop();
    active = null;
  }
  for (const t of batch) t.card.classList.remove("on");
  custom?.card.classList.remove("on");
}
function warn(e) {
  stop();
  status.textContent = e.message;
}
async function play(queue) {
  stop();
  const id = token;
  try {
    context ??= new AudioContext();
    await context.resume();
    function next(i) {
      if (token !== id || !queue[i]) return;
      const { card, audio, trace } = queue[i];
      const buffer = context.createBuffer(1, audio.length, trace.sampleRate);
      buffer.copyToChannel(audio, 0);
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      active = node;
      const start = context.currentTime + (i ? 0.24 : 0);
      node.onended = () => {
        if (token !== id) return;
        active = null;
        card.classList.remove("on");
        next(i + 1);
      };
      node.start(start);
      const cursor = card.querySelector(".cursor");
      function animate() {
        if (active !== node) return;
        const t = context.currentTime - start;
        if (t >= 0) card.classList.add("on");
        cursor.style.left = Math.max(0, Math.min(1, t / buffer.duration) * 100 * queue[i].fraction) + "%";
        requestAnimationFrame(animate);
      }
      animate();
    }
    next(0);
  } catch (e) { warn(e); }
}
function download(card, selector, filename, content, type) {
  const a = card.querySelector(selector);
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
}
function draw(take, extent) {
  const { card, trace:t, audio, scene, label, note, color } = take;
  card.style.setProperty("--accent", color);
  card.querySelector("h2").textContent = label;
  card.querySelector("p").textContent = note;
  const playButton = card.querySelector("button");
  playButton.setAttribute("aria-label", label + "を再生");
  playButton.onclick = () => play([take]);
  const file = "Genesis-" + t.lang + "-" + (take.filename ?? scene) + "-" + Math.round(t.intensity * 100);
  if (!card.isConnected) {
    download(card, ".wav", file + ".wav", encodeWav(audio,t.sampleRate), "audio/wav");
    download(card, ".trace", file + ".json", JSON.stringify(t,null,2), "application/json");
  }
  const path = [];
  let gap = true;
  for (const [i,hz] of t.pitchHz.entries()) {
    if (hz === null) { gap = true; continue; }
    const x = (i + 0.5) * 420 / extent.length;
    const y = 75 - 67 * Math.log(hz / extent.min) / Math.log(extent.max / extent.min);
    path.push((gap ? "M" : "L") + x + " " + y);
    gap = false;
  }
  const wave = [];
  const step = extent.length * 480 / 420;
  for (let i=0; i*step < audio.length; i++) {
    let peak=0;
    for (let j=Math.floor(i*step); j<Math.min(audio.length, (i+1)*step); j++)
      peak = Math.max(peak, Math.abs(audio[j]));
    const r = 38 * peak / extent.peak;
    wave.push("M" + i + " " + (42 - r) + "v" + (r*2));
  }
  card.querySelector("svg").innerHTML =
    '<path stroke="#dce1e6" d="M0 8H420 M0 42H420 M0 75H420" stroke-dasharray="3 4"/>' +
    '<path stroke="'+color+'" opacity=".19" d="'+wave.join("")+'"/>' +
    '<path stroke="'+color+'" fill="none" stroke-width="2.8" stroke-linejoin="round" d="'+path.join("")+'"/>';
  take.fraction = t.pitchHz.length / extent.length;
  card.querySelector(".meta").textContent = "出だし " + t.onsetMs + " ms　発話 " + t.speechMs + " ms";
  if (!card.isConnected) get(take === custom ? "custom" : "list").append(card);
}
function clearCustom() {
  if (custom) {
    for (const a of custom.card.querySelectorAll("a")) URL.revokeObjectURL(a.href);
    get("custom").replaceChildren();
    custom = null;
  }
  get("mixplay").disabled = true;
}
function updateMix() {
  stop();
  clearCustom();
  if (!get("extra").open || !batch.length) return;
  try {
    const from = get("from").value, to = get("to").value, weight = Number(get("ratio").value);
    const {text, intensity} = batch[0].trace;
    const state = blendScenes(from, to, weight / 100);
    const take = perform(text, {lang, scene:from, intensity, state});
    take.trace.blend = {from, to, amount:weight/100};
    const title = k => roles.find(r=>r[0]===k)[1].split(" ")[1];
    custom = { ...take, scene:from, label:"自由演出", color:"#825426", filename:from+"-"+to+"-"+weight,
      note:title(from)+" "+(100-weight)+"%　"+title(to)+" "+weight+"%",
      card:get("card").content.firstElementChild.cloneNode(true) };
    get("mixplay").disabled = false;
    drawAll();
  } catch (e) { warn(e); }
}
function drawAll() {
  const takes = custom ? [...batch,custom] : batch;
  const pitch = takes.flatMap(t => t.trace.pitchHz.filter(Boolean));
  const extent = { min:Math.min(...pitch)*0.96, max:Math.max(...pitch)*1.04,
    length:Math.max(...takes.map(t=>t.trace.pitchHz.length)), peak:Math.max(...takes.map(t=>t.trace.peak)) };
  for (const t of takes) draw(t,extent);
}
function reset() {
  clearTimeout(timer);
  stop();
  clearCustom();
  for (const t of batch)
    for (const a of t.card.querySelectorAll("a")) URL.revokeObjectURL(a.href);
  batch = [];
  get("list").replaceChildren();
  get("all").disabled = true;
}
function build() {
  reset();
  const intensity = Number(get("intensity").value)/100;
  try {
    const text = input.value.trim();
    batch = roles.map(([scene,label,note,color]) => ({
      scene, label, note, color, card: get("card").content.firstElementChild.cloneNode(true),
      ...perform(text, {lang,scene,intensity}),
    }));
    if (get("extra").open) updateMix();
    else drawAll();
    get("all").disabled = false;
    const guesses = batch[0].trace.guessed;
    status.textContent = [guesses.length ? "読みを推測した単語　"+guesses.join("、") : "",
      intensity === 0 ? "演出なし。4つとも同じ読みです。" : ""].filter(Boolean).join("　");
  } catch (e) { reset(); warn(e); }
}
function queue(ms) {
  reset();
  status.textContent = "音声を準備中…";
  timer = setTimeout(build,ms);
}
for (const key of Object.keys(lines)) get(key).onclick = () => {
  lines[lang] = input.value;
  lang = key;
  input.value = lines[key];
  for (const k of Object.keys(lines)) get(k).setAttribute("aria-pressed",String(k===lang));
  get("hint").textContent = lang === "ja" ? "かなで入力。語尾に「？」を付けると、読み方も変わります。"
    : "英文を入力。強調したい単語を BLUE のように大文字にできます。";
  queue(10);
};
get("form").onsubmit = e => { e.preventDefault(); queue(10); };
input.oninput = () => { reset(); status.textContent = "「反映」で新しい台詞を合成します。"; };
get("intensity").oninput = e => {
  get("amount").textContent = e.target.value + "%";
  queue(200);
};
get("extra").ontoggle = () => {
  updateMix();
  if (!get("extra").open && batch.length) drawAll();
};
for (const id of ["ratio","from","to"]) get(id).onchange = updateMix;
get("mixplay").onclick = () => { if (custom) play([custom]); };
get("all").onclick = () => play(batch);
get("stop").onclick = stop;
build();
