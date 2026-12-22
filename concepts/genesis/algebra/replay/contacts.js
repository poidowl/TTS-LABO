const { events, phrases, stats, totals } = JSON.parse($("data").textContent);
const factors = ["前の音の保持", "隣の音の補正", "音の端の強弱", "閉鎖と破裂"];
const aims = {
  rise: "立ち上がり　dB",
  peak: "立ち上がりの位置　ms",
  shape: "周波数の輪郭　dB",
  spectrum: "帯域レベル　dB",
  change: "時間変化　dB",
};
const options = {
  all: "発音規則すべて",
  before: "直前だけ外す",
  after: "直後だけ外す",
  both: "直前と直後を外す",
  off: "全域で音の端の補正を外す",
};
const fmt = (v) => f(v, 3);
const seq = (e) => [e.prev, e.symbol, e.post].map((v) => (v === "#" ? "端" : v)).join(" → ");
const title = (e) => f(e.stamp) + " 秒　" + seq(e);
const ms = (m) => f(m, 0) + " ms";
function chooseOption(id, label, value) {
  const op = el("option", label);
  op.value = value;
  $(id).append(op);
}
const displayRoute = (name) => (name === "dm02" ? "AKINA DM02" : "FS01　乱数種 " + name.split("-")[1]);
for (const [i, e] of events.entries()) chooseOption("pick", title(e), String(i));
for (const key of Object.keys(totals)) chooseOption("route", displayRoute(key), key);
for (const [key, label] of Object.entries(aims)) chooseOption("aim", label, key);
let index = 0,
  seed = "108",
  meter = "wide",
  audio = {},
  gain = 1;
const describe = (target, items) => {
  const box = $(target);
  box.replaceChildren();
  for (const [label, value, hint, style] of items) {
    const wrap = el("div");
    wrap.append(el("span", label), el("b", value, style), el("small", hint));
    box.append(wrap);
  }
};
for (const s of Object.keys(stats)) {
  const btn = button("seeds", s, () => {
    seed = s;
    choose($("seeds").children, btn);
    show();
  });
  btn.setAttribute("aria-pressed", String(seed === s));
}
for (const [m, name] of [
  ["wide", "20 ms 採点窓"],
  ["inner", "両端の5 msを除く"],
]) {
  const btn = button("meter", name, () => {
    meter = m;
    choose($("meter").children, btn);
    show();
  });
  btn.setAttribute("aria-pressed", String(meter === m));
}
const entries = [
  ["stream", "🍎 配信の録音", "同じ節を聴く"],
  ["all", "🦍 発音規則すべて", "長さは録音にそろえる"],
  ["before", "🎺 直前だけ外す", "子音の前の10 ms"],
  ["after", "🐼 直後だけ外す", "子音の後の10 ms"],
];
function chain(b, keys) {
  play(
    b,
    () =>
      keys.map((k) =>
        clip(k === "stream" ? "配信の録音" : k === "contact" ? "破裂の規則なし" : options[k], audio[k]),
      ),
    gain,
  );
}
for (const [k, label, note] of entries) button("playerRow", label, (b) => chain(b, [k]), note);
$("sequence").onclick = () => chain($("sequence"), ["stream", "all", "before"]);
const sum = (xx) => xx.reduce((a, b) => a + b, 0);
$("overPlay").onclick = () => chain($("overPlay"), ["stream", "contact", "all"]);
$("overAlone").onclick = () => chain($("overAlone"), ["contact"]);
$("toTrace").onclick = () => $("overwriting").scrollIntoView();
$("backToPlot").onclick = () => $("pick").scrollIntoView({ block: "center" });
function overMove(next) {
  select(next);
  $("overwriting").scrollIntoView();
}
$("overPrev").onclick = () => overMove(index - 1);
$("overNext").onclick = () => overMove(index + 1);
function overwrite(e, ix = 0) {
  const t = e.trace,
    diff = t.vs[ix],
    peer = diff && events.find((q) => q.at === diff.at);
  const count = t.changed.length,
    allBytes = e.bytes;
  $("toTrace").textContent = diff
    ? "↓ 二つの譜面の差　" + sum(diff.simple) + " → " + sum(diff.packed) + " バイト"
    : "↓ 破裂の形を書き込んだ位置を見る";
  $("overTitle").textContent = diff ? "同じ譜面になった二つの子音" : "閉鎖と破裂の形を書き込む";
  $("overPoint").textContent = title(e) + (diff ? "　と　" + title(peer) : "");
  const point = (q) => [
    title(q),
    f(q.target.wide.step, 3),
    f(q.measurements["108"].all.wide.step, 3),
    ms(q.trace.first * 10),
  ];
  table(
    "overPair",
    ["出現位置と並び", "録音の増分 dB", "規則あり dB", "上書き開始"],
    [point(e), ...(peer ? [point(peer)] : [])],
  );
  describe(
    "overStats",
    diff
      ? [
          ["書き込む前の差", sum(diff.simple) + " バイト", "子音の " + allBytes + " バイトのうち", "a"],
          ["書き込んだ後の差", sum(diff.packed) + " バイト", "同じ二音を比較", "b"],
          [
            "数値の差がある座標",
            sum(diff.plain) + " → " + sum(diff.full),
            "FS01に丸める前の " + count * 141 + " 座標中",
            "c",
          ],
        ]
      : [
          ["子音の長さ", ms(e.ms), count + " 行", "a"],
          ["書き込みの始まり", ms(t.first * 10), "子音の先頭から", "b"],
          ["規則で変わる部分", sum(t.changed) + " バイト", allBytes + " バイト中", "c"],
        ],
  );
  const group = events.filter((q) => q.group === e.group);
  const where = (q) => ms((q.at - phrases[e.group].at) * 10);
  $("overScope").textContent =
    "選択中の節の対象 " +
    group.length +
    " 音だけ、子音の形を書き換える規則を切り替える。再生開始から " +
    where(e) +
    (peer ? (peer.group === e.group ? " と " + where(peer) : "。もう一方は別の節") : "") +
    "。時間と高さ、子音の外の譜面、乱数種108は固定。表の増分は20 ms窓。";
  const buttons = $("overPeers");
  buttons.replaceChildren();
  if (t.vs.length > 1)
    for (const [i, q] of t.vs.entries()) {
      const b = button("overPeers", "比較先 " + title(events.find((y) => y.at === q.at)), () =>
        overwrite(e, i),
      );
      b.setAttribute("aria-pressed", String(ix === i));
    }
  const range = (i) => 10 * i + "〜" + 10 * (i + 1);
  if (diff) {
    table(
      "overRows",
      ["時間 ms", "二音の差　前 → 後", "座標の差　前 → 後"],
      diff.simple.map((v, i) => [
        range(i),
        v + " → " + diff.packed[i] + " B",
        diff.plain[i] + " → " + diff.full[i],
      ]),
    );
  } else {
    table(
      "overRows",
      ["時間 ms", "書き換え対象", "変化したバイト"],
      t.changed.map((v, i) => [range(i), i < t.first ? "音量の上限" : "全座標", v + " B"]),
    );
  }
  $("overExplain").textContent =
    (diff
      ? "前と後は、どちらも同じ二音の比較。各行は10 ms、発音を表す数値が141個、FS01にすると132バイト。計算結果の一致とバイトの一致を別々に調べる。"
      : "表はこの子音に破裂の規則を適用したときの各行の変化。") +
    "譜面が同じでも、隣の音との重なりや雑音の乱数列の位置が違えば、鳴る波形に差が出る。バイト数は音の違いの大きさを表さない。";
  $("overRule").textContent =
    "子音の基本形は " +
    t.release.n +
    " 例、次の音を指定した補正は " +
    t.release.pair +
    " 例。解放を置く位置は子音の終わりから決め、今回は先頭から " +
    ms(t.release.offset * 10) +
    "。そこから20 msさかのぼり、先頭より前なら先頭から終端まで書き込む。上書きが始まる前は音量に上限をかける。";
  $("overRaw").textContent = JSON.stringify(
    [e, ...(peer ? [peer] : [])].map((q) => ({
      s: title(q),
      keys: q.trace.keys,
      release: q.trace.release,
      changed: q.trace.changed,
    })),
    null,
    2,
  );
}
function select(i) {
  stop();
  index = (i + events.length) % events.length;
  const e = events[index],
    p = phrases[e.group];
  $("pick").value = String(index);
  $("peers").replaceChildren();
  if (e.peers.length) {
    $("peers").append(el("b", "譜面が一致した音へ"));
    for (const peer of e.peers) {
      const j = events.findIndex((x) => x.at === peer);
      button("peers", title(events[j]), () => select(j), "子音の " + e.bytes + " バイトが同じ", "action");
    }
  } else $("peers").append(el("span", "同じ子音で全バイトが一致する別の例は、この検査にはない。", "note"));
  audio = Object.fromEntries(Object.entries(p.audio).map(([k, v]) => [k, unpack(v)]));
  gain = Math.min(3, 0.9 / Math.max(...Object.values(audio).map(peak), 1e-5));
  $("epoch").textContent =
    e.symbol + "　再生開始から " + ms((e.at - p.at) * 10) + " 〜 " + ms((e.stop - p.at) * 10);
  const here = events.filter((q) => q.group === e.group);
  $("scope").textContent =
    "前後つきで " +
    f(p.ms / 1000) +
    " 秒。節内の対象 " +
    here.length +
    " 音に同じ条件を適用。各ボタンは同じゲインで再生する。";
  $("equal").textContent =
    "選択した子音の " +
    e.ms / 10 +
    " 行、計 " +
    e.bytes +
    " バイトがすべての端の切り替えで一致。直前の変更は " +
    e.changed[0] +
    " バイト、直後は " +
    e.changed[1] +
    " バイト。下は子音区間の SHA-256。";
  $("digest").textContent = e.sha256;
  overwrite(e);
  show();
}
function plot() {
  const e = events[index],
    u = e.measurements[seed];
  const vv = [e.target, u.all, u.before].map((t) => t[meter].db);
  const { g, w, line, txt, path, X, axis } = graph("plot", 215);
  const low = Math.floor(Math.min(...vv.flat()) / 10) * 10 - 10,
    hi = Math.ceil(Math.max(...vv.flat()) / 10) * 10;
  const dy = hi - low >= 70 ? 20 : 10;
  const pad = meter === "inner" ? 10 : 5;
  const Y = axis(
    low,
    hi,
    17,
    181,
    array(1 + Math.floor((hi - low) / dy), (i) => low + dy * i),
  );
  for (const [j, v] of vv.entries()) {
    const col = C[j];
    path(v, Y, col, j === 2 ? 2.1 : 2.7);
    v.forEach((n, i) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(X(i / (v.length - 1)), Y(n), j === 2 ? 2.4 : 4, 0, 2 * Math.PI);
      g.fill();
    });
  }
  const count = vv[0].length;
  for (let i = 0; i < count; i++) {
    if (i % Math.max(1, Math.ceil((count * 42) / w)) === 0)
      txt(String(10 * i + pad), X(i / (count - 1)), 202, C[3], "center", 13);
  }
  txt("ms", w - 2, 213, C[3], "right", 11);
  txt("dB", 5, 12, C[3], "left", 11);
}
function show() {
  const e = events[index],
    u = e.measurements[seed];
  const list = [
    ["配信の録音", e.target[meter], "a"],
    [options.all, u.all[meter], "b"],
    [options.before, u.before[meter], "c"],
  ];
  describe(
    "numbers",
    list.map(([label, v, s]) => [
      label,
      fmt(v.step) + " dB",
      v.err == null ? "高域の最大の増分" : "録音との誤差 " + fmt(v.err) + " dB",
      s,
    ]),
  );
  const cell = (t) => [
    fmt(t.step),
    t.err == null ? "—" : fmt(t.err),
    ms(t.ms + (meter === "inner" ? 10 : 5)),
  ];
  table(
    "experiment",
    ["条件", "高域の最大増分 dB", "誤差 dB", "窓の中心", "中央の変化標本数"],
    [
      ["配信の録音", ...cell(e.target[meter]), "—"],
      ...Object.entries(options).map(([key, title]) => [title, ...cell(u[key][meter]), u[key].middle]),
    ],
  );
  const summary = stats[seed].before;
  $("support").textContent =
    "直前の変更で、子音冒頭5 msの240標本中 " +
    u.before.start_count +
    " 標本、両端5 msを除く中央では " +
    u.before.middle +
    " 標本が変化。20 ms窓で全 " +
    summary.n +
    " 音を比べると、誤差が減る " +
    summary.wins +
    " 音、増える " +
    summary.losses +
    " 音、同じ " +
    summary.ties +
    " 音。";
  $("explain").textContent =
    meter === "wide"
      ? "横軸は子音開始からの時間。20 msの観察窓を10 msずつ送る。最初の窓は直前の音の末尾5 msも拾う。"
      : "両端を5 msずつ外し、中央だけを10 msの窓で測り直した。重なる線は同じ位置に描く。窓の長さと位置が変わるため、値は同じ測り方同士で比べる。";
  plot();
}
function whole() {
  const k = $("aim").value,
    data = totals[$("route").value][k],
    unit = k === "peak" ? " ms" : " dB";
  const row = data.total;
  describe("totals", [
    ["各音の基本形", fmt(row.base) + unit, row.n + " 音の平均", "a"],
    ["四規則すべて", fmt(row.tested) + unit, "差 " + sign(row.delta, 3) + unit, "b"],
    ["改善 / 悪化 / 同じ", row.wins + " / " + row.losses + " / " + row.ties, row.runs + " 区間", "c"],
  ]);
  table(
    "impact",
    ["規則", "単独で加えた差", "最後に加えた差", "順序平均", "順序平均の95%区間"],
    data.factors.map((v, i) => [
      factors[i],
      sign(v.alone.delta, 3),
      sign(v.last.delta, 3),
      sign(v.mean.delta, 3),
      v.mean.interval.map((x) => sign(x, 3)).join(" 〜 "),
    ]),
  );
  table(
    "matrix",
    [...factors, "誤差" + unit, "基本形との差"],
    data.means.map((v, k) => [
      ...factors.map((_, i) => (k & (1 << i) ? "使う" : "—")),
      fmt(v),
      sign(v - row.base, 3),
    ]),
  );
}
$("prev").onclick = () => select(index - 1);
$("next").onclick = () => select(index + 1);
$("pick").onchange = () => select(+$("pick").value);
$("aim").onchange = $("route").onchange = whole;
window.addEventListener("resize", plot);
select(
  Math.max(
    0,
    events.findIndex((e) => e.peers.length),
  ),
);
whole();
