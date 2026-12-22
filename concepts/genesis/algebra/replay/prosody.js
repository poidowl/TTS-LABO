const { rows, origin, clips, totals, gain } = JSON.parse($("data").textContent);
const titles = {
  stream: "🍎 配信の録音",
  tested: "🦍 韻律規則",
  centre: "🎺 中心を合わせる",
  width: "🐼 中心と幅を合わせる",
  flat: "録音の中心で平らに",
};
const notes = {
  stream: "選んだ節を聴く",
  tested: "学習した形と高さ",
  centre: "全体を上下に移動",
  width: "山谷の位置は固定",
};
const labels = { base: "対照", tested: "韻律規則", centre: "中心", width: "中心と幅", flat: "平ら" };
const parts = { centre: "中心のずれ", width: "幅のずれ", shape: "山谷の形と位置" };
const variants = ["stream", "tested", "centre", "width"];
const stamp = (r) => origin / 48000 + r.at / 100;
const shapeLoss = rows.map((r) => r.proposed.pitch_st?.parts.shape ?? -1);
const first = shapeLoss.indexOf(Math.max(...shapeLoss));
let current = Math.max(first, 0),
  mode = "width";
const choices = [];
for (const [i, r] of rows.entries()) {
  const o = el("option", f(stamp(r)) + " 秒　" + r.labels.map((t) => t[2]).join(" "));
  o.value = String(i);
  $("pick").append(o);
}
for (const k of ["centre", "width", "flat"]) {
  const b = button("choices", labels[k] + "を重ねる", () => {
    mode = k;
    draw();
  });
  choices.push(b);
}
function draw() {
  const r = rows[current],
    x = r.pitch;
  const z = graph("plot", 242);
  if (!z) return;
  const { g, line, txt, X, axis, path } = z;
  const data = ["reference", "tested", mode].map((k) => (x[k] || []).map(hz));
  const values = data.flat().filter((t) => t != null);
  const lo = Math.max(0, Math.floor((Math.min(...values) - 15) / 50) * 50),
    hi = Math.ceil((Math.max(...values) + 15) / 50) * 50;
  const dy = 50 * Math.ceil((hi - lo) / 300);
  const y = axis(
    lo,
    hi,
    17,
    199,
    array(1 + Math.floor((hi - lo) / dy), (i) => lo + dy * i),
  );
  const n = r.stop - r.at,
    at = Number($("pos").value);
  const T = (j) => X(j / Math.max(1, n - 1));
  const lab = r.labels.find(([a, b]) => a <= at && at < b);
  for (const [a, b, phone] of r.labels) {
    line(T(a), 17, T(a), 199, "#3c4c59");
    if (T(b) - T(a) > 18) txt(phone, T((a + b - 1) / 2), 12, "#cbd8e2", "center", 12);
  }
  const count = Math.max(1, Math.floor(z.w / 112));
  for (let j = 0; j <= count; j++)
    txt(
      f(stamp(r) + ((n - 1) * j) / (100 * count), 2),
      X(j / count),
      222,
      "#cbd8e2",
      j === count ? "right" : "center",
    );
  path(data[1], y, C[1], 3);
  path(data[2], y, C[2], 1.9);
  for (const [i, p] of data[0].entries()) {
    if (p == null) continue;
    g.fillStyle = C[0];
    g.beginPath();
    g.arc(T(i), y(p), 2.1, 0, Math.PI * 2);
    g.fill();
  }
  line(T(at), 18, T(at), 201, "#ffffffbd");
  $("readout").textContent =
    f(stamp(r) + at / 100, 2) +
    " 秒　" +
    lab[2] +
    "　録音 " +
    f(data[0][at]) +
    "　規則 " +
    f(data[1][at]) +
    "　" +
    labels[mode] +
    " " +
    f(data[2][at]) +
    " Hz";
  $("borrowed").textContent = x[mode] ? "● " + labels[mode] : "";
  choose(choices, choices[["centre", "width", "flat"].indexOf(mode)]);
}
function change(i) {
  stop();
  current = (i + rows.length) % rows.length;
  $("pick").value = String(current);
  const r = rows[current],
    m = r.proposed.pitch_st,
    takes = clips[r.group];
  const get = (k) => clip(titles[k], unpack(takes[k]));
  const peakHere = Math.max(1e-6, ...Object.values(takes).map((t) => peak(unpack(t))));
  const master = Math.min(3 / Math.max(gain, 1e-6), 0.94 / peakHere);
  $("listen").replaceChildren();
  $("extra").replaceChildren();
  $("sequence").replaceChildren();
  for (const k of Object.keys(titles)) {
    if (!takes[k]) continue;
    button(
      k === "flat" ? "extra" : "listen",
      titles[k],
      (b) => {
        if (["centre", "width", "flat"].includes(k)) {
          mode = k;
          draw();
        }
        play(b, () => [get(k)], master);
      },
      notes[k],
    );
  }
  if (m) button("sequence", "▶ 🍎 → 🦍 → 🎺 → 🐼", (b) => play(b, () => variants.map(get), master));
  const n = r.stop - r.at;
  $("pos").max = String(n - 1);
  $("pos").value = String(Math.floor(n / 2));
  $("summary").replaceChildren();
  $("local").replaceChildren();
  $("msg").textContent = m
    ? m.phones +
      "音・" +
      m.frames +
      "点で比較　録音 " +
      f(stamp(r)) +
      "〜" +
      f(stamp(r) + n / 100) +
      " 秒　山谷の相関 " +
      sign(m.correlation, 3)
    : "録音で高さを比較できる点がない節。補正は省略。";
  if (m) {
    for (const [k, title] of Object.entries(parts)) {
      const box = el("div", title);
      box.append(
        el("b", f(m.parts[k], 3) + " 半音²"),
        el("small", m.mse > 0 ? f((100 * m.parts[k]) / m.mse, 1) + " %" : "誤差なし"),
      );
      $("summary").append(box);
    }
    table(
      "local",
      ["この節の高さ", "中心　Hz", "幅　半音", "平均絶対誤差　半音"],
      [
        ["録音の推定値", f(hz(m.means[1])), f(m.sd[1]), "—"],
        ...["tested", "centre", "width", "flat"].map((k) => [
          titles[k],
          f(hz(m.means[k === "tested" ? 0 : 1])),
          f(k === "flat" ? 0 : m.sd[k === "width" && m.sd[0] > 1e-10 ? 1 : 0]),
          f(m.mae[k], 4),
        ]),
      ],
    );
  }
  draw();
}
function summary() {
  const t = totals[$("subset").value + $("long").value];
  const list = [
    ["高さ", t.pitch_st, "半音"],
    ["強さ", t.gain_db, "dB"],
  ].filter((row) => row[1]);
  table(
    "errors",
    ["対象", "節", "音", "点", ...Object.values(labels)],
    list.map(([k, v, u]) => [
      k + "　" + u,
      v.runs,
      v.phones,
      v.frames,
      ...Object.keys(labels).map((c) => f(v.mae[c], 4)),
    ]),
  );
  table(
    "loss",
    ["対象", ...Object.values(parts), "合計"],
    list.map(([k, v, u]) => [
      k + "　" + u + "²",
      ...Object.keys(parts).map((c) => f(v.parts[c], 4)),
      f(v.mse, 4),
    ]),
  );
}
$("prev").onclick = () => change(current - 1);
$("next").onclick = () => change(current + 1);
$("pick").onchange = () => change(Number($("pick").value));
$("pos").oninput = draw;
$("subset").onchange = summary;
$("long").onchange = summary;
$("plot").onclick = (e) => {
  const r = e.target.getBoundingClientRect(),
    n = rows[current].stop - rows[current].at;
  $("pos").value = String(Math.round(((e.clientX - r.left - 40) / (r.width - 53)) * (n - 1)));
  draw();
};
window.addEventListener("resize", draw);
change(current);
summary();
