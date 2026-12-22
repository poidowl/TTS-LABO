const { rows, summary, reading, model, audio, lock } = JSON.parse($("data").textContent);
const repeats = rows.filter((r) => r.paired),
  terms = ["一定", "直線", "二次曲線"];
const ids = ["a", "b", "aa", "bb"];
const title = { base: "変更前", a: "🍎 一度目", b: "🦍 二度目", aa: "🎺 一度目の形", bb: "🐼 二度目の形" };
const opt = (where, label, value) => {
  const o = el("option", label);
  o.value = value;
  $(where).append(o);
};
let active = 0,
  centre = false,
  plan,
  text,
  settings,
  ref,
  cache = {};
const row = () => repeats[active];
const nth = () => +$("degree").value;
const formula = () => row().paired.laws[nth()];
const pitch = (z, t) => z.reduceRight((q, c) => q * t + c, 0);
const norm = (x) => x.map((v) => hz(v));
const gestureName = (r) => r.labels.join(" ");
const notes = [];
function bounds(v, step = 50) {
  const bottom = Math.floor((Math.min(...v) - 0.1) / step) * step,
    top = Math.ceil((Math.max(...v) + 0.1) / step) * step;
  const dy = Math.ceil((top - bottom) / (step * 6)) * step;
  return [bottom, top, array(1 + Math.floor((top - bottom) / dy), (i) => bottom + dy * i)];
}
function plot() {
  if (!settings) return;
  const panel = graph("target", 208);
  if (!panel) return;
  const { axis, txt, path, line, X } = panel;
  const start = ref.a.start,
    end = ref.a.end;
  const vs = [norm(ref[centre ? "aa" : "a"].after), norm(ref[centre ? "bb" : "b"].after), norm(ref.a.before)];
  const [lo, hi, ticks] = bounds(vs.flat());
  const Y = axis(lo, hi, 16, 177, ticks);
  for (const e of plan.events.filter((e) => e.group === settings.group)) {
    const x = X((e.lo - start) / (end - start)),
      z = X((e.hi - start) / (end - start));
    line(x, 15, x, 177, "#3c4c59");
    if (z - x > 19) txt(e.symbol, (x + z) * 0.5, 12, C[4], "center", 12);
  }
  txt("0 ms", X(0), 197, C[4], "left");
  txt(10 * (end - start) + " ms", X(1), 197, C[4]);
  for (let i = 2; i >= 0; i--) path(vs[i], Y, C[i], i === 2 ? 1.6 : 2.5);
  choose(notes, notes[Number(centre)]);
  const d = graph("delta", 202);
  if (!d) return;
  const s = row().paired,
    m = formula();
  const obs = s.a.map((p, i) => p - s.b[i]),
    p = array(101, (i) => pitch(m.diff, i / 50 - 1));
  const [min, max, grid] = bounds([...p, ...obs, 0], 1);
  const y = d.axis(min, max, 13, 164, grid);
  d.line(d.X(0), y(0), d.X(1), y(0), "#6b8296");
  d.path(p, y, C[1], 2.8);
  s.x.forEach((z, i) => {
    const x = d.X((z + 1) / 2);
    d.g.fillStyle = C[0];
    d.g.beginPath();
    d.g.arc(x, y(obs[i]), 4, 0, Math.PI * 2);
    d.g.fill();
    if (i === 0 || i === s.x.length - 1 || d.w > 60 * s.x.length)
      d.txt(row().labels[s.ids[i]], x, 186, C[4], "center");
  });
}
function phrases() {
  const r = row(),
    q = r.paired,
    m = formula();
  $("count").textContent = active + 1 + " / " + repeats.length + " 組";
  $("range").textContent = r.seconds.map(([a, b]) => f(a) + " 〜 " + f(b) + " 秒").join("　と　");
  $("meaning").textContent =
    "一度目から二度目を引いた差。横軸 x は最初の比較点で −1、最後で +1。式は 定数 ＋ 傾き × x ＋ 曲がり × x²。高さは220 Hzからの半音数。";
  table(
    "terms",
    ["選んだ式", "定数", "傾き", "曲がり"],
    ["a", "b", "diff"].map((k, i) => [["一度目", "二度目", "差"][i], ...array(3, (j) => sign(m[k][j], 5))]),
  );
  table(
    "loss",
    ["試した式", "係数の個数", "全音に合わせる　半音", "一音ずつ外す　半音"],
    q.laws.map((p, i) => [terms[i], i + 1, f(p.fit_mae, 4), f(p.mae, 4)]),
  );
  table(
    "landmarks",
    ["音", "一度目 Hz", "二度目 Hz", "差　半音", "外したときの予測", "予測 − 差"],
    q.ids.map((ix, i) => [
      ix + 1 + "　" + r.labels[ix],
      f(hz(q.a[i])),
      f(hz(q.b[i])),
      sign(q.a[i] - q.b[i], 4),
      sign(m.predictions[i], 4),
      sign(m.errors[i], 4),
    ]),
  );
}
function prepare() {
  stop();
  cache = {};
  settings = null;
  $("notice").textContent = "";
  const group = +$("part").value,
    m = formula();
  ref = Object.fromEntries(ids.map((k) => [k, transplant(plan, group, m[k[0]], k.length === 2)]));
  const mode = $("renderer").value;
  const report = Object.fromEntries(ids.map((k) => [k, { shift: ref[k].delta, hz: norm(ref[k].after) }]));
  settings = {
    reading: text,
    group,
    mode,
    degree: nth(),
    source: row().seconds,
    labels: row().labels,
    model: lock.model,
    formula: m,
    report,
    begin: ref.a.start,
    end: ref.a.end,
  };
  const alt = plan.events.filter((e) => e.requested && e.requested !== e.symbol);
  $("detail").textContent =
    "高さを替えた範囲は " +
    ref.a.start * 10 +
    " 〜 " +
    ref.a.end * 10 +
    " ms。🎺 と 🐼 はこの節の半音の平均が変更前と一致するように全体を上下させた。" +
    (alt.length
      ? "代用した音　" + alt.map((e) => e.requested + " → " + e.symbol).join("、") + "。"
      : "代用した音なし。") +
    (mode === "dm" ? "DM02では有声音の高さを215〜420 Hzに収める。" : "FS01の残差の乱数種は108。") +
    " 図は符号化前。周波数を動かすと位相や帯域配分も変わりうる。";
  phrases();
  plot();
}
function chooseLine() {
  const next = $("line").value;
  const q = engine.generate(next, model);
  const parts = [...new Set(q.events.filter((e) => e.group >= 0).map((e) => e.group))];
  $("part").replaceChildren();
  for (const g of parts) {
    const events = q.events.filter((e) => e.group === g);
    const name = events
      .filter((e) => e.symbol === "cl" || "a i u e o I U N".split(" ").includes(e.requested))
      .map((e) => e.kana + "ー".repeat(e.long || 0))
      .join("");
    opt("part", name || events.map((e) => e.symbol).join(" "), g);
  }
  $("part").value = String(parts[Math.floor(parts.length / 2)]);
  plan = q;
  text = next;
  prepare();
}
function take(k) {
  if (cache[k]) return cache[k];
  const view = k === "base" ? plan.frames : ref[k].frames;
  let x;
  if (settings.mode === "fs") {
    const code = engine.encode132(view);
    x = sparkless(code, { glottalDepth: 0, plosiveGuard: false, residualScale: 1, seed: 108 });
  } else {
    const dm = engine.encode8(view);
    x = engine.instrument(dm).full;
  }
  return (cache[k] = clip(title[k], x));
}
function safe(fn) {
  try {
    if (text !== $("line").value) chooseLine();
    $("notice").textContent = "";
    fn();
  } catch (e) {
    $("pick").value = String(active);
    issue(e);
  }
}
function groupVolume() {
  const high = Math.max(...["base", ...ids].map((k) => peak(take(k).x)));
  return Math.min(3, 0.93 / Math.max(high, 1e-6));
}
function saveFile(filename, blob) {
  const a = el("a"),
    url = URL.createObjectURL(blob);
  a.download = filename;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function output() {
  const gap = 14400,
    v = groupVolume(),
    len = ids.reduce((n, k) => n + take(k).x.length, 0) + gap * 3;
  const block = new Uint8Array(44 + 2 * len),
    w = new DataView(block.buffer);
  block.set([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0]);
  w.setUint32(4, 36 + 2 * len, true);
  w.setUint32(24, 48000, true);
  w.setUint32(28, 96000, true);
  w.setUint16(32, 2, true);
  w.setUint16(34, 16, true);
  block.set([100, 97, 116, 97], 36);
  w.setUint32(40, 2 * len, true);
  let j = 0;
  for (const k of ids) {
    for (const x of take(k).x) w.setInt16(44 + 2 * j++, Math.round(v * x * 32768), true);
    j += gap;
  }
  return block;
}
function selectPair(i) {
  active = (i + repeats.length) % repeats.length;
  $("pick").value = String(active);
  prepare();
}
repeats.forEach((r, i) => opt("pick", f(r.seconds[0][0]) + " 秒　" + gestureName(r), i));
table(
  "allpairs",
  ["推定音素列", "採用音数", ...terms],
  repeats.map((r) => [gestureName(r), r.paired.ids.length, ...r.paired.laws.map((l) => f(l.mae, 4))]),
);
table(
  "masks",
  ["音ごとの条件", "組数", ...terms],
  ["one", "three", "paired"].map((k, i) => [
    ["両側1点以上", "両側3点以上", "さらにラベル一致・重み0.5以上"][i],
    summary[k].pairs,
    ...summary[k].mae.map((v) => f(v, 4)),
  ]),
);
$("source").onclick = () => {
  const r = row();
  play($("source"), () =>
    ["a", "b"].map((k, i) => clip(["配信の一度目", "配信の二度目"][i], unpack(audio[r[k]]))),
  );
};
for (const [i, label] of ["🍎 🦍　高さごと", "🎺 🐼　中心をそろえる"].entries())
  notes.push(
    button("views", label, () => {
      centre = !!i;
      plot();
    }),
  );
for (const k of ids)
  button(
    "takes",
    title[k],
    (b) =>
      safe(() => {
        centre = k.length === 2;
        plot();
        play(b, () => [take(k)], groupVolume());
      }),
    k.length === 2 ? "台詞の平均にそろえる" : "高さの差も残す",
  );
$("base").onclick = () => safe(() => play($("base"), () => [take("base")], groupVolume()));
$("four").onclick = () => safe(() => play($("four"), () => ids.map(take), groupVolume()));
$("sound").onclick = () =>
  safe(() => saveFile("gesture-" + settings.mode + ".wav", new Blob([output()], { type: "audio/wav" })));
$("params").onclick = () =>
  safe(() =>
    saveFile("gesture.json", new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" })),
  );
$("part").onchange = $("degree").onchange = $("renderer").onchange = () => safe(prepare);
$("pick").onchange = () => safe(() => selectPair(+$("pick").value));
$("prev").onclick = () => safe(() => selectPair(active - 1));
$("next").onclick = () => safe(() => selectPair(active + 1));
$("apply").onclick = () => safe(prepare);
$("line").oninput = () => {
  stop();
  $("notice").textContent =
    $("line").value === text ? "" : "「この読みで組む」で更新。再生時も入力した読みを使う。";
};
$("line").onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing) safe(prepare);
};
window.addEventListener("resize", plot);
$("line").value = reading;
try {
  chooseLine();
} catch (e) {
  issue(e);
}
