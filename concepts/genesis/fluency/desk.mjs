import { compare, summary } from "./compare.mjs";
import { encodeWav } from "../../../src/wav.mjs";

const $ = id => document.getElementById(id);
const examples = {
  ja: ["あたまにほんをのせて、ゆっくりあるいてみよう。", "あめのなかを、あるいてかえろう。", "おかえり", "ほしのひかり、すこしずつ、ちかづいてきたよ。"],
  en: ["Can you read the little blue book?", "Welcome home.", "I want to walk with you.", "You are here."],
};
const labels = {
  original: ["🍎 変更前", "#344e80"],
  guarded: ["🎺 ベーンあり", "#00695c"],
  retimed: ["🦍 時間調整だけ", "#925221"],
};
const urls = [], cards = {};
let lang = "ja", takes, ctx, source, tick, generation = 0, run = 0;
function file(bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  urls.push(url);
  return url;
}
function stop() {
  run++;
  if (source) source.stop();
  source = null;
  cancelAnimationFrame(tick);
  for (const card of Object.values(cards)) card.classList.remove("on");
}
function message(s, error = false) {
  $("status").textContent = s;
  $("status").classList.toggle("error", error);
}
async function play(...keys) {
  stop();
  const ticket = run;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    if (ticket !== run) return;
    const next = () => {
      if (ticket !== run) return;
      const key = keys.shift();
      if (!key) { stop(); return; }
      const { audio, trace } = takes[key];
      const buffer = ctx.createBuffer(1, audio.length, trace.sampleRate);
      buffer.copyToChannel(audio, 0);
      const node = source = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      cards[key].classList.add("on");
      const time = ctx.currentTime;
      node.onended = () => {
        if (ticket !== run) return;
        cancelAnimationFrame(tick);
        cards[key].classList.remove("on");
        source = null;
        if (keys.length) setTimeout(next, 240);
      };
      node.start();
      function frame() {
        if (ticket !== run) return;
        $("pos").value = Math.floor((ctx.currentTime - time) * 100);
        draw();
        tick = requestAnimationFrame(frame);
      }
      frame();
    };
    next();
  } catch (e) {
    stop();
    message("再生できません。各ボタン下の WAV を保存できます。 " + e.message, true);
  }
}
function card(key, note) {
  const [label, color] = labels[key], { audio, trace } = takes[key];
  const box = cards[key] = document.createElement("article");
  box.style.setProperty("--tone", color);
  const button = document.createElement("button");
  button.textContent = "▶ " + label;
  button.onclick = () => play(key);
  const footer = document.createElement("div"), wav = document.createElement("a");
  footer.className = "foot";
  wav.href = file(encodeWav(audio, trace.sampleRate), "audio/wav");
  wav.download = "Genesis-" + lang + "-" + key + ".wav";
  wav.textContent = "↓ WAV";
  wav.setAttribute("aria-label", label + "の WAV を保存");
  footer.append(note, wav);
  box.append(button, footer);
  return box;
}

function draw() {
  if (!takes || $("result").hidden) return;
  const canvas = $("plot"), c = canvas.getContext("2d");
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
  const metric = $("metric").value, at = Number($("pos").value);
  const keys = $("extra").open ? ["original","retimed","guarded"] : ["original","guarded"];
  const n = takes.original.measured.hops.length;
  const x = i => (i+0.5)*w/n;
  const ceiling = Math.max(0.01, ...keys.map(k => Math.max(...takes[k].measured.hops.map(v=>v[metric] ?? 0))));
  const y = v => h-10 - v*(h-26)/ceiling;
  if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
    canvas.width = Math.round(w*ratio); canvas.height = Math.round(h*ratio);
  }
  c.setTransform(ratio,0,0,ratio,0,0);
  c.clearRect(0,0,w,h);
  c.fillStyle = "#d9f0e5";
  for (const j of takes.guarded.trace.fluency) if (j.timing)
    c.fillRect((j.lo+1)*w/n, 0, (j.timing.length-2)*w/n,h);
  c.fillStyle = "#dfe6e1";
  for (const scale of [0,0.5,1]) c.fillRect(0,y(ceiling*scale),w,1);
  $("values").replaceChildren();
  for (const key of keys) {
    const { hops } = takes[key].measured;
    const [label, color] = labels[key];
    c.strokeStyle = color;
    c.lineWidth = key === "original" ? 3.5 : 1.6;
    c.globalAlpha = key === "original" ? 0.52 : 1;
    c.setLineDash(key === "retimed" ? [3,3] : []);
    c.beginPath();
    let active = false;
    hops.forEach((hop,i) => {
      const v = hop[metric];
      if (v === null) { active = false; return; }
      if (active) c.lineTo(x(i),y(v));
      else c.moveTo(x(i),y(v));
      active = true;
    });
    c.stroke();
    const value = document.createElement("span");
    value.style.color = color;
    value.textContent = label + "　" + (hops[at][metric] ?? "測定外");
    $("values").append(value);
  }
  c.globalAlpha = 1;
  c.fillStyle = "#162e32";
  c.fillRect(x(at),0,1.5,h);
  const ev = takes.original.trace.events.find(e => e.lo <= at && at < e.hi);
  const name = !ev || ev.silent ? "休み" : [ev.kana || ev.word,ev.phone].filter(Boolean).join("  /  ");
  $("marker").textContent = (at*10+5) + " ms　" + name;
  $("caption").textContent = metric === "vane" ?
    "響きが動く方向の実効次元を、30 ms 離れた二つの窓で比べた差の絶対値。" :
    "音量をそろえた24帯域のスペクトルが、10 ms でどれだけ動いたか。";
}
function refresh() {
  stop();
  const job = ++generation;
  takes = null;
  while (urls.length) URL.revokeObjectURL(urls.pop());
  $("result").hidden = true;
  const text = $("line").value.trim(), scene = $("scene").value;
  message("同じ譜面から三通り合成しています…");
  setTimeout(() => {
    if (job !== generation) return;
    try {
      takes = compare(text,{lang,scene});
      const report = summary(takes), trace = takes.guarded.trace;
      const changed = trace.fluency.filter(j=>j.timing);
      message(text + (report.guessed.length ? "　読みを推測した語　" + report.guessed.join(", ") : ""));
      $("cards").replaceChildren(card("original","従来の進み方"),
        card("guarded",changed.length ? changed.length + "か所を調整" : "変更なし"));
      $("third").replaceChildren(card("retimed","折れ曲がりを抑える"));
      $("why").textContent = "候補を調べた " + report.margins + " か所のうち、ベーンの条件で選択が変わったのは " + report.vetoed + " か所です。";
      $("length").textContent = "各 " + trace.samples/48 + " ms　発話 " + trace.speechMs + " ms";
      $("pos").max = takes.original.measured.hops.length - 1;
      $("pos").value = changed[0] ? changed[0].lo+1 : Math.floor(Number($("pos").max)/2);
      const data = Object.fromEntries(Object.entries(takes).map(([key,{trace,measured}]) => [key,{trace, measured}]));
      $("json").href = file(JSON.stringify({report,...data}), "application/json");
      $("result").hidden = false;
      draw();
    } catch (e) {
      takes = null;
      $("result").hidden = true;
      message(e.message, true);
    }
  }, 20);
}
function select(id) {
  lang = id;
  for (const k of Object.keys(examples)) $(k).setAttribute("aria-pressed",String(k===lang));
  $("line").value = examples[lang][0];
  $("examples").replaceChildren(...examples[lang].map((text,i) => {
    const b = document.createElement("button");
    b.textContent = (lang==="ja" ? ["頭に本","雨の中","おかえり","星の光"] : ["Blue book","Welcome","Walk","Here"])[i];
    b.onclick = () => { $("line").value = text; refresh(); };
    return b;
  }));
  refresh();
}
$("form").onsubmit = e => { e.preventDefault(); refresh(); };
$("scene").onchange = refresh;
$("ja").onclick = () => select("ja");
$("en").onclick = () => select("en");
$("pair").onclick = () => play("original","guarded");
$("stop").onclick = stop;
$("metric").onchange = $("extra").ontoggle = $("pos").oninput = draw;
$("plot").onpointerdown = e => {
  stop();
  $("pos").value = Math.floor(e.offsetX / $("plot").clientWidth * (Number($("pos").max)+1));
  draw();
};
window.addEventListener("resize",draw);
select("ja");
