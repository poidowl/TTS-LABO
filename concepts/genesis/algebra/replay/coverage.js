const { windows, reports } = JSON.parse($("data").textContent);
const names = { train: "前半", holdout: "後半" };
const setNames = {
  all: "変更した全コマ",
  inside: "ラベル内の変更",
  outside: "ラベル外の変更",
  untouched: "変更せず",
};
const spanNames = { all: "全体", inside: "ラベルあり", outside: "ラベルなし" };
const stamp = (i) => f(i / 100) + " 秒";
let win, sounds, gain;
function now() {
  return +$("time").value;
}
function row(part, i) {
  const rep = reports[part],
    j = rep.points.indexOf(i);
  if (j < 0) return null;
  const levels = rep.bands[$("ms").value].levels.map((x) => x[j]);
  const ratio = levels.map(([low, high]) => high - low);
  const err = ratio.slice(1).map((q) => Math.abs(q - ratio[0]));
  return { levels, ratio, err, difference: err[1] - err[0] };
}
function draw() {
  const plot = graph("curves", 278);
  if (!plot) return;
  const { X, axis, txt, line, g, path } = plot,
    { begin, end, hops: h } = win;
  const n = end - begin,
    xx = (i) => X(i / Math.max(1, n - 1));
  const top = Math.max(500, 100 * Math.ceil(Math.max(...h.dio) / 100));
  const Y = axis(0, top, 16, 170, [100, 215, 300, 420, top]),
    D = axis(-100, 0, 196, 250, [-90, -55, 0]);
  for (let i = 0; i < n; i++) {
    const a = xx(Math.max(0, i - 0.5)),
      w = xx(Math.min(n - 1, i + 0.5)) - a;
    if (h.label[i]) {
      g.fillStyle = "#73dec91c";
      g.fillRect(a, 14, w, 236);
    }
    if (h.before[i] !== h.after[i]) {
      g.fillStyle = "#be97ff45";
      g.fillRect(a, 14, w, 160);
      g.fillStyle = C[2];
      g.fillRect(a, 178, w, 6);
    }
  }
  const positive = (t) => (t > 0 ? t : null);
  path(h.before.map(positive), Y, C[1], 2.4);
  path(
    h.db.map((v) => Math.max(-100, v)),
    D,
    C[4],
    1.5,
  );
  for (let i = 0; i < n; i++) {
    const v = h.after[i];
    if (v !== h.before[i]) line(xx(Math.max(i - 0.5, 0)), Y(v), xx(Math.min(n - 1, i + 0.5)), Y(v), C[2], 4);
    for (const [t, k] of [
      [h.before[i], 1],
      [h.raw[i], 5],
      [h.dio[i], 0],
    ]) {
      if (t > 0) {
        g.fillStyle = C[k];
        g.beginPath();
        g.arc(xx(i), Y(t), k === 5 ? 2.3 : 1.5, 0, 2 * Math.PI);
        g.fill();
      }
    }
  }
  const t = now(),
    x = xx(t);
  line(x, 4, x, 251, "#fff", 1.3);
  const ticks = plot.w < 500 ? 2 : 5;
  for (let j = 0; j <= ticks; j++) {
    const i = Math.round(((n - 1) * j) / ticks);
    txt(f((begin + i) / 100) + "s", xx(i), 270, C[4], j === 0 ? "left" : j === ticks ? "right" : "center");
  }
}
function card(name, value, detail) {
  const d = el("div");
  d.append(el("span", name), el("b", value), el("small", detail));
  $("cards").append(d);
}
function seek(i) {
  $("time").value = i;
  i = now();
  const { begin, hops: h, part } = win,
    t = begin + i,
    score = row(part, t);
  $("where").replaceChildren(
    el("b", names[part] + "　" + stamp(t) + "　" + (h.label[i] ? "音素 " + h.label[i] : "音素ラベルなし")),
    el("span", h.agreed[i] ? "二手法の合意条件を満たす" : "合意条件外", h.agreed[i] ? "a" : "muted"),
  );
  const N = (v) => (v > 0 ? f(v, 1) : "—");
  $("cards").replaceChildren();
  card("🍎 二手法の候補　Hz", N(h.dio[i]) + " ／ " + N(h.raw[i]), "DIO＋補正 ／ Neon");
  card("🦍 Neonの処理　Hz", N(h.fold[i]) + " → " + N(h.before[i]), "折り返し後 → 平滑・符号化後");
  card("🎺 試した指示　Hz", N(h.after[i]), score ? "上限で止める" : "このコマの指示は同じ");
  $("hint").textContent = score
    ? "二帯の強さの差　🍎 " +
      sign(score.ratio[0]) +
      " dB　🦍 " +
      sign(score.ratio[1]) +
      " dB　🎺 " +
      sign(score.ratio[2]) +
      " dB。配信音との差は " +
      f(score.err[0], 4) +
      " → " +
      f(score.err[1], 4) +
      " dB。"
    : "このコマは比較集計の変更対象外。配信音の強さは " + f(h.db[i]) + " dBFS。";
  $("motor").hidden = !h.neon_osc;
  if (h.neon_osc) {
    table(
      "motorTable",
      ["処理", "指示", "平滑", "発声の補正・再平滑", "両端の揺れ", "発振器"],
      [
        ["neon", "🦍 Neon", h.before[i]],
        ["cap", "🎺 上限", h.after[i]],
      ].map(([k, label, v]) => [
        label,
        N(v),
        ...["smooth", "reshape", "target", "osc"].map((key) => N(h[k + "_" + key][i])),
      ]),
    );
  }
  $("ola").hidden = !h.olaBins;
  if (h.olaBins) {
    const quota = reports[part].phase;
    $("noiseNote").textContent =
      "このコマで位相が変わった周波数は " +
      h.olaChanged[i] +
      " / " +
      h.olaBins[i] +
      " 本。" +
      names[part] +
      "全体では " +
      quota.angle_changed +
      " / " +
      quota.angle_frames +
      " コマ。" +
      (h.olaBins[i] === 0 ? "この位置には無声成分の指示なし。" : "") +
      "この区間で位相をそろえる前後の最大差はRMS " +
      f(Math.max(...h.olaRms), 7) +
      "。";
    for (const b of $("noise").children) b.disabled = !h.olaRms.some(Boolean);
  }
  $("exact").textContent = JSON.stringify(
    {
      sample: t * 480,
      ...Object.fromEntries(Object.entries(h).map(([k, x]) => [k, x[i]])),
      window_ms: +$("ms").value,
      ...score,
    },
    null,
    2,
  );
  draw();
}
function pick(n, t) {
  stop();
  $("pick").value = String(n);
  win = windows[n];
  sounds = win.sounds.map((w, i) =>
    clip(["🍎 配信音", "🦍 NeonのDM02", "🎺 上限で止める", "🎺 無声だけ位相をそろえる"][i], unpack(w)),
  );
  gain = Math.min(3, 0.9 / Math.max(...sounds.map((c) => peak(c.x)), 1e-5));
  $("time").max = win.end - win.begin - 1;
  seek(t == null ? win.initial : t - win.begin);
}
function jump(part, i, listen) {
  const n = windows.findIndex((w) => w.part === part && w.begin <= i && i < w.end);
  pick(n, i);
  $("viewer").scrollIntoView({ block: "start" });
  if (listen) $("plays").lastElementChild.click();
}
function results() {
  const rows = [],
    counts = [],
    tails = [],
    all = [];
  $("losses").replaceChildren();
  const width = $("ms").value;
  for (const [part, r] of Object.entries(reports)) {
    const title = names[part];
    for (const [key, name] of Object.entries(setNames)) {
      const a = r.bands[width][key];
      if (!a.n) continue;
      rows.push([title + "　" + name, a.n, f(a.mae[0], 3), f(a.mae[1], 3), a.less, a.more, a.same]);
    }
    for (const [key, name] of Object.entries(spanNames)) {
      const c = r.counts[key];
      counts.push([
        title + "　" + name,
        f(c.hops / 100) + " 秒",
        f(c.power_share * 100, 3) + "%",
        c.agreed,
        c.over,
        c.above,
        c.both_over,
        c.below,
        c.selected,
      ]);
    }
    tails.push(
      title +
        "はDM02の " +
        r.changes +
        " バイトを変更。合成波形で差が出たのは全 " +
        r.counts.all.hops +
        " コマのうち " +
        r.affected +
        " コマ。",
    );
    for (const i of r.points) {
      const a = row(part, i);
      all.push([
        title + "　" + stamp(i),
        ...a.ratio.map((x) => f(x, 3)),
        ...a.err.map((x) => f(x, 4)),
        sign(a.difference, 4),
      ]);
      if (a.difference > 1e-8)
        button("losses", "▶ " + title + "　" + stamp(i) + "　" + sign(a.difference, 4) + " dB", () =>
          jump(part, i, true),
        );
    }
  }
  if (!$("losses").children.length) $("losses").textContent = "この窓幅で遠ざかった変更コマはありません。";
  $("tail").textContent = tails.join("　");
  table(
    "balance",
    ["窓幅 " + width + " ms", "コマ", "🦍 誤差 dB", "🎺 誤差 dB", "近づく", "遠ざかる", "同じ"],
    rows,
  );
  table(
    "counts",
    [
      "区間",
      "長さ",
      "二乗和の割合",
      "合意",
      "Neon >420",
      "うち合意",
      "両方 >420で合意",
      "Neon <215で合意",
      "変更",
    ],
    counts,
  );
  table("full", ["時刻", "🍎 差 dB", "🦍 差 dB", "🎺 差 dB", "🦍 誤差", "🎺 誤差", "誤差の増減"], all);
  let j = 0;
  for (const [part, r] of Object.entries(reports))
    for (const i of r.points) {
      const cell = $("full").querySelector("tbody").rows[j++].cells[0],
        b = el("button", cell.textContent);
      b.onclick = () => jump(part, i, false);
      cell.replaceChildren(b);
    }
}
windows.forEach(({ part, begin, end, changes }, i) =>
  $("pick").add(
    new Option(
      names[part] + "　" + f(begin / 100) + "–" + stamp(end) + "　変更 " + changes + " コマ",
      String(i),
    ),
  ),
);
$("pick").onchange = () => pick(+$("pick").value);
$("prev").onclick = () => pick((+$("pick").value + windows.length - 1) % windows.length);
$("next").onclick = () => pick((+$("pick").value + 1) % windows.length);
$("left").onclick = () => seek(now() - 1);
$("right").onclick = () => seek(now() + 1);
$("time").oninput = () => seek(now());
$("curves").onclick = (e) =>
  seek(
    Math.round(
      Math.max(0, (e.offsetX - 40) / (Math.floor($("curves").getBoundingClientRect().width) - 53)) *
        +$("time").max,
    ),
  );
$("ms").onchange = () => {
  results();
  seek(now());
};
for (const [i, [name, help]] of [
  ["🍎 配信音", "同じ時刻を聴く"],
  ["🦍 NeonのDM02", "高さを折り返した指示"],
  ["🎺 上限で止める", "選んだコマだけ420 Hz"],
  ["🐼 三つを続ける", "配信 → Neon → 420 Hz"],
].entries())
  button(
    "plays",
    name,
    (b) => play(b, () => (i === 3 ? sounds.slice(0, 3) : [sounds[i]]), gain),
    help,
    i === 3 ? "action" : undefined,
  );
function inspectEffects() {
  const matrix = [],
    comments = [];
  for (const [part, rep] of Object.entries(reports)) {
    if (!rep.probe) continue;
    const name = names[part];
    $("propagation").hidden = false;
    for (const [k, v] of Object.entries(rep.probe)) {
      const t = v.first;
      const st = (t) => (t == null ? "—" : stamp(rep.origin + t));
      matrix.push([
        name + "　" + (k === "full" ? "通常処理" : "端の揺れなし"),
        st(t.edit),
        st(t.smooth),
        st(t.reshape),
        st(t.target),
        st(t.osc),
        t.pcm === null ? "—" : f(rep.origin / 100 + t.pcm / 48000, 6) + " 秒",
        v.rescue.map((x) => f(x, 2)).join(" / "),
      ]);
    }
    const u = rep.probe.full;
    if (u.first.pcm !== null)
      button("go", name + "　最初に波形が違う場所", () =>
        jump(part, rep.origin + Math.floor(u.first.pcm / 480), true),
      );
    if (u.edited_hz)
      comments.push(
        name +
          "の変更コマでの発振器中央値は🦍 " +
          f(u.edited_hz[0]) +
          " Hz、🎺 " +
          f(u.edited_hz[1]) +
          " Hz。",
      );
    if (rep.phase?.peak != null) {
      const time = rep.origin + rep.phase.peak;
      button("go", name + "　無声の位相差が最大　" + stamp(time), () => {
        jump(part, time, false);
        $("noise").lastElementChild.click();
      });
      const x = rep.phase.bands["40"].all;
      if (x.n)
        comments.push(
          "無声の位相をそろえた後の二帯の平均誤差は " +
            f(x.mae[1], 4) +
            " dB、そろえる前は " +
            f(rep.bands["40"].all.mae[1], 4) +
            " dB。どちらも窓幅40 ms。",
        );
    }
  }
  if (matrix.length) {
    table(
      "stages",
      ["条件", "指示", "平滑後", "再平滑後", "端の処理後", "発振器", "波形", "平坦時の描き直し量"],
      matrix,
    );
    $("response").textContent = comments.join("　");
  }
}
button("noise", "▶ 🎺 無声の位相をそろえた音", (b) => play(b, () => [sounds[3]], gain));
button("noise", "▶ 🎺 そろえる前 → そろえた後", (b) => play(b, () => sounds.slice(2), gain));
inspectEffects();
results();
pick(0);
addEventListener("resize", draw);
