"use strict";
const $ = (s) => document.getElementById(s);
const el = (tag, txt, cls) => {
  const e = document.createElement(tag);
  if (txt !== undefined) e.textContent = txt;
  if (cls) e.className = cls;
  return e;
};
const f = (n, k = 2) => (n == null ? "—" : n.toFixed(k));
const sign = (n, k = 2) => (n == null ? "—" : (n > 0 ? "+" : "") + f(n, k));
const hz = (v) => (v == null ? null : 220 * 2 ** (v / 12));
const array = (n, cb) => Array.from({ length: n }, (_, i) => cb(i));
const { survey, clk, test } = JSON.parse($("data").textContent);
const records = survey.pairs;
const C = ["#73dec9", "#ffbd87", "#c3b2ff", "#ed9cca", "#e4e7ee", "#90b5ff"];
const table = (id, headers, rows) => {
  const root = $(id),
    tbl = el("table"),
    head = el("thead"),
    body = el("tbody"),
    r = el("tr");
  for (const h of headers) r.append(el("th", h));
  head.append(r);
  for (const row of rows) {
    const tr = el("tr");
    for (const q of row) tr.append(el("td", q));
    body.append(tr);
  }
  tbl.append(head, body);
  root.replaceChildren(tbl);
};
function choose(buttons, b) {
  for (const item of buttons) item.setAttribute("aria-pressed", String(b === item));
}
function button(root, txt, fn, note, cls) {
  const b = el("button", undefined, cls);
  b.append(el("b", txt));
  if (note) b.append(el("small", note));
  b.onclick = () => fn(b);
  $(root).append(b);
  return b;
}
function unpack(s) {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
    dv = new DataView(b.buffer);
  return Float32Array.from({ length: (b.length - 44) / 2 }, (_, i) => dv.getInt16(44 + 2 * i, true) / 32768);
}
function peak(w) {
  let pk = 0;
  for (const x of w) pk = Math.max(pk, Math.abs(x));
  return pk;
}
function clip(name, x) {
  return { name, x };
}
let act = "pair",
  ctx,
  node,
  nonce = 0,
  anim;
function stop() {
  nonce++;
  cancelAnimationFrame(anim);
  if (node) {
    node.onended = null;
    try {
      node.stop();
    } catch {}
    node.disconnect();
    node = null;
  }
  $("transport").hidden = true;
  document.querySelectorAll(".running").forEach((x) => x.classList.remove("running"));
}
function issue(e) {
  stop();
  $("notice").textContent = String(e?.message || e);
}
async function play(b, source, volume = null) {
  stop();
  const id = nonce;
  try {
    $("notice").textContent = "";
    ctx ??= new AudioContext({ sampleRate: 48000 });
    await ctx.resume();
    if (id !== nonce) return;
    const items = source();
    const total = items.reduce((n, t) => n + t.x.length, 0) + 14400 * (items.length - 1);
    const g = volume ?? Math.min(3, 0.9 / Math.max(...items.map((t) => peak(t.x)), 1e-5));
    const buf = ctx.createBuffer(1, total, 48000);
    let k = 0;
    for (const it of items) {
      it.pos = k;
      buf.copyToChannel(
        Float32Array.from(it.x, (v) => v * g),
        0,
        k,
      );
      k += it.x.length + 14400;
    }
    node = ctx.createBufferSource();
    node.buffer = buf;
    node.connect(ctx.destination);
    b.classList.add("running");
    $("transport").hidden = false;
    const zero = ctx.currentTime;
    node.onended = () => {
      if (id === nonce) stop();
    };
    node.start(zero);
    function update() {
      if (id !== nonce) return;
      const p = (ctx.currentTime - zero) * 48000;
      const t = items.find((r) => p >= r.pos && p < r.pos + r.x.length);
      $("player").textContent = t?.name || "次の音へ";
      $("timer").textContent = f(p / 48000, 2) + " / " + f(total / 48000, 2) + " 秒　×" + f(g);
      $("playHead").style.width = Math.min(98, (98 * p) / total) + "%";
      anim = requestAnimationFrame(update);
    }
    update();
  } catch (e) {
    if (nonce === id) issue(e);
  }
}
$("stop").onclick = stop;
addEventListener("keydown", (e) => {
  if (e.key === "Escape") stop();
});
function graph(id, height) {
  const c = $(id),
    d = Math.min(devicePixelRatio || 1, 2),
    w = Math.floor(c.getBoundingClientRect().width);
  if (!w) return;
  c.style.height = height + "px";
  c.width = w * d;
  c.height = height * d;
  const g = c.getContext("2d");
  g.scale(d, d);
  const X = (t) => 40 + (w - 53) * t;
  function txt(text, x, y, col = "#c0cbd7", align = "right", size = 13) {
    g.fillStyle = col;
    g.textAlign = align;
    g.font = size + "px sans-serif";
    g.fillText(String(text), x, y);
  }
  function line(x, y, a, b, col, th = 1) {
    g.beginPath();
    g.strokeStyle = col;
    g.lineWidth = th;
    g.moveTo(x, y);
    g.lineTo(a, b);
    g.stroke();
  }
  function axis(lo, hi, top, bottom, ticks) {
    const Y = (v) => bottom - ((bottom - top) * (v - lo)) / (hi - lo);
    for (const y of ticks) {
      txt(y, 34, Y(y) + 4);
      line(X(0), Y(y), X(1), Y(y), "#2d4152");
    }
    return Y;
  }
  function path(data, scale, colour, thin = 1.9) {
    g.lineWidth = thin;
    g.strokeStyle = colour;
    g.beginPath();
    let pen = false;
    for (const [j, v] of data.entries()) {
      if (v == null) {
        pen = false;
        continue;
      }
      const x = X(j / (data.length - 1)),
        y = scale(v);
      if (pen) g.lineTo(x, y);
      else g.moveTo(x, y);
      pen = true;
    }
    g.stroke();
  }
  return { w, g, txt, line, axis, path, X };
}
let rec = records[0];
function drawPair() {
  const p = graph("profile", 285);
  if (!p) return;
  const { X, g, line, txt, axis, w } = p;
  const start = rec.score?.events[0].lo || 0;
  const n = rec.score ? rec.score.events.at(-1).hi - start : rec.n;
  const q = rec.score;
  if (!q) {
    txt("録音の比較だけ利用可能", w / 2, 130, C[4], "center");
    return;
  }
  const observed = ["a", "b"].flatMap((k) => q[k].phones.flatMap((x) => x.values.map(hz)));
  const lo = Math.floor(Math.min(...observed) / 50) * 50,
    hi = Math.ceil(Math.max(...observed) / 50) * 50;
  const interval = Math.max(10, Math.ceil((hi - lo) / 40) * 10);
  const hzMax = lo + interval * 4;
  const level = Math.max(4, Math.ceil(Math.max(...q.a.db.map(Math.abs), ...q.b.db.map(Math.abs)) / 2) * 2);
  const H = axis(
    lo,
    hzMax,
    35,
    159,
    array(5, (i) => lo + i * interval),
  );
  const D = axis(-level, level, 198, 259, [-level, 0, level]);
  txt("Hz", 34, 19);
  txt("dB", 34, 185);
  const rel = (t) => X((t - start) / n);
  for (const [j, e] of q.events.entries()) {
    const left = rel(e.lo),
      right = rel(e.hi);
    if (!q.common[j]) {
      g.save();
      g.beginPath();
      g.rect(left, 28, right - left, 236);
      g.clip();
      for (let x = left - 250; x < right; x += 8) line(x, 260, x + 235, 25, "#384351a0");
      g.restore();
    }
    line(left, 27, left, 262, "#67849548");
    txt(
      e.symbol,
      (left + right) / 2,
      19,
      q.common[j] ? C[4] : "#adbbcd",
      "center",
      Math.min(15, Math.max(10, (right - left) / e.symbol.length)),
    );
  }
  line(X(1), 27, X(1), 262, "#67849548");
  for (const [k, side] of ["a", "b"].entries()) {
    const f = q[side];
    for (const [i, e] of q.events.entries()) {
      const u = f.phones[i];
      for (const [j, st] of u.st.entries()) {
        if (st == null) continue;
        const x = rel(e.lo + ((j + 0.5) * (e.hi - e.lo)) / u.st.length),
          y = H(hz(st));
        if (!q.common[i]) {
          line(x - 3, y + 3, x + 3, y - 3, C[k], 1.6);
          line(x - 3, y - 3, x + 3, y + 3, C[k], 1.6);
        } else {
          g.fillStyle = C[k];
          g.beginPath();
          g.arc(x, y, w < 560 ? 1.7 : 2.3, 0, 2 * Math.PI);
          g.fill();
        }
      }
    }
    for (let i = start + 1; i < start + n; i++) {
      const j = i - 1;
      const on = q.common[q.events.findIndex((e) => e.hi > i)];
      g.setLineDash(on ? [] : [3, 3]);
      line(rel(j + 0.5), H(hz(f.st[j])), rel(i + 0.5), H(hz(f.st[i])), C[k], 1.6);
      line(rel(j + 0.5), D(f.db[j]), rel(i + 0.5), D(f.db[i]), C[k], 1.9);
    }
    g.setLineDash([]);
  }
  for (const p of [0, 0.25, 0.5, 0.75, 1])
    txt(
      Math.round(p * n * 10) + (p === 1 ? " ms" : ""),
      X(p),
      280,
      undefined,
      p === 1 ? "right" : "center",
      12,
    );
}
function perform(pick, level, name) {
  const score = rec.score;
  const frames = rec.baseline.map((b, i) => {
    if (!b) return null;
    const row = b.row.slice();
    let tone = b.hz;
    if (pick !== "zero") {
      let who = score[pick[0]],
        st = who.st[i];
      if (pick.endsWith("flat")) st = who.pivot;
      if (pick.endsWith("centred")) st += score.centre - who.pivot;
      tone = hz(st);
    }
    if (level !== "zero") row[140] += score[level].db[i];
    return { row, hz: tone };
  });
  const code = engine.encode132(frames);
  return {
    name,
    code,
    x: sparkless(code, { glottalDepth: 0, plosiveGuard: false, residualScale: 1, seed: 108 }),
  };
}
function renderPair() {
  stop();
  const i = Number($("picked").value);
  rec = records[i];
  $("numPair").textContent = i + 1 + " / " + records.length + " 組";
  $("prev").disabled = i === 0;
  $("next").disabled = i === records.length - 1;
  for (const t of $("shortcut").children) t.setAttribute("aria-pressed", String(+t.dataset.index === i));
  const duration = (k) => rec.details.reduce((s, d) => s + d[k].ms, 0);
  $("span").textContent = "① " + duration("a") + " ms → ② " + duration("b") + " ms";
  $("fromA").textContent = "① " + f(rec.aStart) + " 秒から";
  $("fromB").textContent = "② " + f(rec.bStart) + " 秒から";
  $("aText").textContent =
    (rec.example ? "試聴用の仮名「" + rec.example + "」　" : "") +
    "推定した" +
    rec.n +
    "音　" +
    rec.labels.join("　");
  const q = rec.score;
  for (const id of ["centred", "pitch", "both"]) $(id).disabled = !q;
  $("controls").hidden = !q;
  if (q) {
    const t = q.events;
    $("pol").textContent =
      "配信から波形を足さずに、共通の" +
      (t.at(-1).hi - t[0].lo) * 10 +
      " msをFS01で合成。高さを受け取れるのは" +
      q.common.filter(Boolean).length +
      "音。両方で値の採れた音の位置から高さを半音で補間し、強さは各音の学習値との差の中央値を補間した。範囲外では端の値を保つ。";
  } else $("aText").textContent += "　合成を保留　" + rec.reason;
  $("counts").replaceChildren();
  for (const [k, label] of [
    ["one", "両方で1コマ以上"],
    ["three", "両方で3コマ以上"],
    ["paired", "3コマ以上とラベルの一致※"],
  ]) {
    const x = rec[k],
      c = el("div");
    c.append(
      el("span", label),
      el("b", x.n > 1 ? "幅 " + f(x.spread) + " 半音" : "—", "num"),
      el("small", x.n + "音を比較"),
    );
    $("counts").append(c);
  }
  table(
    "phones",
    ["推定音", "① ms", "② ms", "① Hz", "② Hz", "高さの差　半音", "① dBFS", "② dBFS", "採用コマ ① / ②"],
    rec.details.map((e) => [
      e.symbol,
      e.a.ms,
      e.b.ms,
      f(hz(e.a.st)),
      f(hz(e.b.st)),
      sign(e.step),
      f(e.a.level_db),
      f(e.b.level_db),
      e.a.n + " / " + e.b.n,
    ]),
  );
  const { baseline, ...data } = rec;
  $("raw").textContent = JSON.stringify(data, null, 2);
  drawPair();
}
for (const [i, r] of records.entries())
  $("picked").add(
    new Option(
      i + 1 + "　" + (r.example || r.labels.join(" ")) + "　 " + f(r.aStart) + "秒・" + f(r.bStart) + "秒",
      String(i),
    ),
  );
function pick(i) {
  $("picked").value = String(i);
  renderPair();
}
const seen = new Set();
const quick = [...survey.shortcuts, ...records.keys()];
for (const i of quick) {
  if (i < 0 || i >= records.length) continue;
  if (seen.size >= 3) break;
  const r = records[i],
    phones = r.labels.join(" ");
  if (seen.has(phones)) continue;
  seen.add(phones);
  const b = button("shortcut", r.example || r.labels.join(""), () => pick(i));
  b.dataset.index = i;
}
$("picked").onchange = renderPair;
$("prev").onclick = () => pick(+$("picked").value - 1);
$("next").onclick = () => pick(+$("picked").value + 1);
$("source").onclick = () =>
  play($("source"), () =>
    ["a", "b"].map((k, i) => clip("配信音　" + (i ? "②" : "①"), unpack(survey.sources[rec[k + "Audio"]]))),
  );
for (const [key, title] of [
  ["centred", "高さの中心をそろえた"],
  ["pitch", "高さだけ"],
  ["both", "高さと強さ"],
  ["cross", "高さと強さを交換"],
  ["gain", "強さだけ"],
  ["flat", "高さの中央値だけ"],
]) {
  $(key).onclick = () =>
    play($(key), () =>
      ["a", "b"].map((k, j) => {
        const p = key === "gain" ? "zero" : k + (["centred", "flat"].includes(key) ? key : "");
        const g = key === "cross" ? (j ? "a" : "b") : ["gain", "both"].includes(key) ? k : "zero";
        return perform(p, g, title + "　" + (j ? "②" : "①"));
      }),
    );
}
$("mix").onclick = () =>
  play($("mix"), () => [
    perform(
      $("pChoice").value,
      $("gChoice").value,
      "高さ　" + $("pChoice").selectedOptions[0].text + "　強さ　" + $("gChoice").selectedOptions[0].text,
    ),
  ]);
const descr = {
  stream: ["🍎 配信音", "録音を切り出した"],
  independent: ["独立ピーク", "FS01 52 B　部分音10本"],
  dm: ["Neon", "DM02で全編を再合成"],
  observed: ["🦍 変更前", "実測からFS01 132 B"],
  carry: ["🎺 1コマ変更", "後続の位相を引き継ぐ"],
  restore: ["🐼 位相を戻す", "次のコマから🦍へ戻す"],
  turn: ["＋100 Hz", "1コマで1周"],
  half: ["＋50 Hz", "1コマで半周"],
  restart: ["途切れで数え直す", "周期音0本で区切る"],
};
const quietKeys = ["observed", "carry", "restore", "turn", "half"];
function drawClock() {
  if (!clk) return;
  const p = graph("spectrum", 263);
  if (!p) return;
  const { meta: t, views } = clk,
    ids = ["stream", "independent", "dm", "observed", "carry"].filter((k) => views[k]);
  const { X, axis, w, txt, line } = p;
  const size = $("windowMs").value;
  const h = axis(-95, -5, 34, 230, [-90, -70, -50, -30, -10]);
  for (let i = 0; i <= 1000; i += w > 650 ? 100 : 250) {
    const x = X(i / 1000);
    line(x, 34, x, 230, "#293947");
    txt(i + (i === 1000 ? " Hz" : ""), x, 252, undefined, i === 1000 ? "right" : "center");
  }
  const panel = $("legend");
  panel.replaceChildren();
  for (const k of ids) {
    const b = el("span", descr[k][0]);
    b.style.color = C[ids.indexOf(k)];
    panel.append(b);
  }
  for (const k of ids.slice().reverse()) {
    const z = views[k].db[size].map((v) => Math.min(-5, Math.max(-95, v)));
    p.path(z, h, C[ids.indexOf(k)], 1.65);
  }
  const entry = t.choices[t.at - t.lo];
  for (const [v, c] of [
    [t.dio_hz, C[0]],
    [entry.encodedHz, C[2]],
  ]) {
    const x = X(v / 1000);
    line(x, 30, x, 230, c + "aa");
    txt(f(v, 1), x, 20, c, v === t.dio_hz ? "right" : "left", 12);
  }
  const r = graph("rms", 228);
  if (!r) return;
  const hs = r.axis(-100, 0, 20, 167, [-100, -80, -60, -40, -20, 0]);
  const keys = ["carry", "restore", "turn", "half"];
  const count = t.hi - t.lo,
    order = [0, 2, 3, 1];
  const px = r.X((t.at - t.lo + 0.5) / count);
  r.line(px, 10, px, 170, C[4]);
  for (const i of order) {
    const vals = t.differences[keys[i]].hop_rms;
    for (const [j, s] of vals.entries()) {
      if (!s) continue;
      const x = r.X((j + 0.5) / count),
        v = hs(Math.max(-100, 20 * Math.log10(s)));
      if (j && vals[j - 1] > 0)
        r.line(r.X((j - 0.5) / count), hs(Math.max(-100, 20 * Math.log10(vals[j - 1]))), x, v, C[i], 1.6);
      r.g.beginPath();
      r.g.arc(x, v, 1.8, 0, 2 * Math.PI);
      r.g.fillStyle = C[i];
      r.g.fill();
    }
  }
  for (const j of [0, 0.25, 0.5, 0.75, 1]) {
    r.txt(
      f(t.frame0_samples / 48000 + (j * count) / 100, 2),
      r.X(j),
      184,
      undefined,
      j === 1 ? "right" : "center",
      11,
    );
  }
  keys.forEach((k, i) =>
    r.txt(
      ["引継ぎ", "戻す", "＋100 Hz", "＋50 Hz"][i],
      r.X((i + 0.5) / 4),
      215,
      C[i],
      "center",
      w < 500 ? 11 : 14,
    ),
  );
}
function clockInit() {
  const { meta: t, views } = clk,
    entry = t.choices[t.at - t.lo];
  const when = t.frame0_samples / 48000 + (t.at - t.lo) / 100;
  $("phTitle").textContent = f(when) + "秒　10 msの高さを変える";
  $("phIntro").textContent =
    "DIO＋精密化で " +
    f(t.dio_hz, 3) +
    " Hz、Neonで " +
    f(entry.rawHz, 3) +
    " Hz。Neonは " +
    f(entry.foldedHz, 3) +
    " Hzに折り返し、平滑化と量子化で " +
    f(entry.encodedHz, 3) +
    " Hzを記録した。🎺 は🦍の1コマに " +
    f(t.coding_hz, 3) +
    " Hzを渡した。楽器の比較と、一つの楽器での変更を分けて聴ける。";
  const normal = Math.min(3, 0.89 / Math.max(...Object.values(views).map((v) => peak(unpack(v.audio)))));
  const audition = (b, keys) =>
    play(b, () => keys.map((k) => clip(descr[k][0], unpack(views[k].audio))), normal);
  for (const id of Object.keys(descr))
    if (views[id]) button("clkPlayers", descr[id][0], (b) => audition(b, [id]), descr[id][1]);
  for (const keys of [
    ["stream", "independent", "dm"],
    ["observed", "carry", "restore"],
    ["observed", "turn", "half"],
    ["observed", "restart"],
  ]) {
    if (keys.every((k) => views[k]))
      button("cmpClocks", "▶ " + keys.map((k) => descr[k][0]).join(" → "), (b) => audition(b, keys));
  }
  $("windowMs").onchange = drawClock;
  const rows = quietKeys.slice(1).map((k) => {
    const w = t.differences[k],
      z = t.proofs[k],
      n = z?.rows.filter((a) => a.delta_byte.some((b) => b !== 0)).length ?? 0;
    return [
      descr[k][0],
      f(z?.delta_hz ?? t.coding_hz - t.dio_hz, 5),
      n,
      z?.checked ?? "—",
      w.first == null ? "—" : f((t.frame0_samples + w.first) / 48000, 5),
      w.stop == null ? "—" : f((t.frame0_samples + w.stop) / 48000, 5),
      w.samples,
    ];
  });
  table(
    "clkTable",
    ["変更", "上げ幅 Hz", "後続の変化行", "検算した部分音", "差の開始 秒", "差の終端 秒", "差のある標本数"],
    rows,
  );
  $("phRule").textContent =
    "1コマの前後に休止がなければ、次の行から第 h 部分音の位相差は h × 0.010秒 × 高さの差 Hz 周。整数周を除いた分が次の休止まで残る。＋100 Hzではすべて整数周、＋50 Hzは奇数次だけ半周。実際の変更では第1部分音の時計で " +
    f((t.proofs.carry.turns % 1) * 360, 4) +
    "度の差。符号化後は1周256段階の丸めがある。波形差は無音の間などで途切れる。";
  $("clkProof").textContent = JSON.stringify(
    { input: entry, fromDIO: t.dio_hz, proofs: t.proofs, restart: clk.restart },
    null,
    2,
  );
}
const systems = {
  "fs01-basic": "🍎 音ごとの基本形",
  "fs01-A": "🦍 発音だけ",
  "fs01-UAP": "🎺 三つの規則",
  "dm02-UAP": "🐼 三つの規則をAKINAへ",
  solo02: "Genesis Solo 02",
  "neon-say": "Neon　かなから直接",
  "dm02-basic": "AKINA　音ごとの基本形",
  "fs01-UAP-variant": "三つの規則 ＋ 無声化",
  "fs01-UA": "発話・発音",
  "fs01-AP": "発音・韻律",
  "fs01-P": "韻律だけ",
  "fs01-U": "発話だけ",
  "fs01-UP": "発話・韻律",
};
function align(a, b) {
  const cost = array(a.length + 1, (i) => array(b.length + 1, (j) => i + j));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      cost[i][j] = Math.min(
        cost[i - 1][j] + 1,
        cost[i][j - 1] + 1,
        cost[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]),
      );
  const cells = [];
  let i = a.length,
    j = b.length;
  while (i || j) {
    if (i && j && cost[i][j] === cost[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]))
      cells.unshift([a[--i], b[--j]]);
    else if (!j || (i && cost[i][j] === cost[i - 1][j] + 1)) cells.unshift([a[--i], "□"]);
    else cells.unshift(["□", b[--j]]);
  }
  return cells;
}
const modes = [...document.querySelectorAll("[data-level]")];
let normalized = false,
  voiceGain = 1;
function sentence() {
  stop();
  const n = +$("words").value,
    row = test.sentences[n],
    wrap = $("caseList");
  $("rPrev").disabled = n === 0;
  $("rNext").disabled = n === test.sentences.length - 1;
  wrap.replaceChildren();
  for (const [k, title] of Object.entries(systems)) {
    const t = row.cases[k];
    if (!t) continue;
    const tokens = t[normalized ? "ctc_norm" : "ctc"].map((q) =>
      q === "I" || q === "U" ? q.toLowerCase() : q,
    );
    const count = t[normalized ? "edits_norm" : "edits"];
    const box = el("div", undefined, "case"),
      b = el("button"),
      hint = el("small", (k.startsWith("fs01") ? "FS01" : "") + "　" + t.ms + " ms");
    b.append(el("b", "▶ " + title), hint);
    b.onclick = () => play(b, () => [clip(title + "　" + row.text, unpack(t.audio))], voiceGain);
    const panel = el("div"),
      grid = el("div", undefined, "ctc");
    for (const [a, c] of align(row.reference, tokens)) {
      const s = el("span", undefined, a === c ? "" : "different");
      s.append(el("b", a), el("b", c));
      grid.append(s);
    }
    panel.append(
      el(
        "div",
        "HuBERT　" + count + " 編集 / " + row.n + " 音　　Vosk　" + (t.vosk.text || "聞き取れず"),
        "note",
      ),
      grid,
    );
    box.append(b, panel);
    wrap.append(box);
  }
  $("trialRaw").textContent = JSON.stringify(row, (key, val) => (key === "audio" ? undefined : val), 2);
}
function readingInit() {
  const rows = test.sentences,
    systemsAll = Object.entries(systems).filter(([k]) => test.summary[k]);
  voiceGain = Math.min(3, 0.9 / Math.max(...rows.flatMap((v) => Object.values(v.cases).map((q) => q.peak))));
  $("trialCount").textContent = rows.length + "文　" + rows.reduce((n, r) => n + r.n, 0) + "音";
  for (const [i, r] of rows.entries()) $("words").add(new Option(i + 1 + "　" + r.text, String(i)));
  $("words").onchange = sentence;
  for (const b of modes)
    b.onclick = () => {
      normalized = b.dataset.level === "norm";
      choose(modes, b);
      sentence();
    };
  for (const [k, j] of [
    ["rPrev", -1],
    ["rNext", 1],
  ])
    $(k).onclick = () => {
      $("words").selectedIndex += j;
      sentence();
    };
  table(
    "trialTable",
    ["合成条件", "文", "かなの音数", "そのままの編集数", "音量統一後の編集数", "判定同士の編集数"],
    systemsAll.map(([k, desc]) => {
      const z = test.summary[k];
      return [desc, z.n, z.phones, z.edits, z.edits_norm, z.change];
    }),
  );
  sentence();
}
const tabs = [...document.querySelectorAll("[data-tab]")];
function draw() {
  if (act === "pair") drawPair();
  if (act === "phase") drawClock();
}
tabs.forEach((b) => {
  const s = b.dataset.tab;
  b.hidden = (s === "phase" && !clk) || (s === "reading" && !test);
  b.onclick = () => {
    stop();
    act = s;
    choose(tabs, b);
    for (const a of document.querySelectorAll("article")) a.hidden = a.id !== s;
    draw();
  };
});
if (clk) clockInit();
if (test) readingInit();
renderPair();
addEventListener("resize", draw);
