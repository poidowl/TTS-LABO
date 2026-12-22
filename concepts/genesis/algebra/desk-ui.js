const $ = (id) => document.getElementById(id);
const many = (selector) => [...document.querySelectorAll(selector)];
const { stats, model, presets, references, report, evidence } = JSON.parse($("data").textContent);
const { U, A, P } = model;
const C = ["#73dec9", "#ffbd87", "#c3b2ff", "#b6c9db", "#f6f3ed"];
const elem = (name, txt, css) => {
  const x = document.createElement(name);
  if (txt != null) x.textContent = txt;
  if (css) x.className = css;
  return x;
};
const f = (x, n = 2) => (x == null ? "—" : Number(x).toFixed(n));
const signed = (x, n = 2) => (x > 0 ? "+" : "") + f(x, n);
const pressed = (b) => b.getAttribute("aria-pressed") === "true";
const setPressed = (b, is) => b.setAttribute("aria-pressed", String(is));
const message = (err) => {
  $("problem").hidden = !err;
  $("problem").textContent = err?.message || err || "";
};
function table(id, headers, rows) {
  const t = elem("table"),
    tr = elem("tr"),
    thead = elem("thead"),
    tbody = elem("tbody");
  headers.forEach((v) => tr.append(elem("th", v)));
  thead.append(tr);
  t.append(thead, tbody);
  for (const row of rows) {
    const r = elem("tr");
    row.forEach((v) => r.append(Array.isArray(v) ? elem("td", v[0], v[1]) : elem("td", v)));
    tbody.append(r);
  }
  $(id).replaceChildren(t);
}
function tips(id, list) {
  $(id).replaceChildren(
    ...list.map(([name, val, desc]) => {
      const d = elem("div");
      d.append(elem("small", name), elem("b", val, "num"), elem("small", desc));
      return d;
    }),
  );
}
function save(name, data, mime = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = elem("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function wav(x) {
  const a = new Uint8Array(44 + 2 * x.length),
    v = new DataView(a.buffer);
  function text(i, s) {
    a.set(
      [...s].map((c) => c.charCodeAt(0)),
      i,
    );
  }
  text(0, "RIFF");
  v.setUint32(4, a.byteLength - 8, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 48000, true);
  v.setUint32(28, 96000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, 2 * x.length, true);
  const amax = maxabs(x);
  for (let i = 0; i < x.length; i++)
    v.setInt16(
      44 + 2 * i,
      Math.max(-32768, Math.min(32767, Math.round((x[i] * 32768) / Math.max(1, amax / 0.99)))),
      true,
    );
  return a;
}
function maxabs(x) {
  let a = 0;
  for (const v of x) a = Math.max(a, Math.abs(v));
  return a;
}
function unpack(s) {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(b.buffer, 44), (v) => v / 32768);
}
const all = (s, fn) => many(s).forEach((el) => el.addEventListener("click", () => fn(el)));
let ref = references[0];
let current,
  base,
  settings = "",
  index = 0,
  timer = 0,
  active = "make",
  refIndex = 0;
let audioCtx,
  node,
  playerAnim = 0,
  nonce = 0;
function silence() {
  nonce++;
  if (node) {
    node.onended = null;
    try {
      node.stop();
    } catch {}
    node.disconnect();
    node = null;
  }
  cancelAnimationFrame(playerAnim);
  playerAnim = 0;
  $("banner").hidden = true;
  many(".playing").forEach((b) => b.classList.remove("playing"));
  if (current) cursor(index);
  if (ref && active === "source") refCursor(refIndex);
  if (active === "result" && take) drawTape();
}
$("stop").onclick = silence;
addEventListener("keydown", (e) => {
  if (e.key === "Escape") silence();
});
async function listen(button, segments) {
  silence();
  message("");
  const id = nonce;
  try {
    audioCtx ??= new AudioContext({ sampleRate: 48000 });
    await audioCtx.resume();
    if (id !== nonce) return;
    const end = segments.reduce((n, s) => n + s.x.length, 0) + (segments.length - 1) * 14400;
    const buf = audioCtx.createBuffer(1, end, 48000);
    let at = 0,
      peak = 0;
    for (const s of segments) {
      peak = Math.max(peak, maxabs(s.x));
      buf.copyToChannel(Float32Array.from(s.x), 0, at);
      s.start = at;
      at += s.x.length + 14400;
    }
    node = audioCtx.createBufferSource();
    node.buffer = buf;
    const gain = audioCtx.createGain();
    gain.gain.value = Math.min(3, 0.88 / Math.max(peak, 1e-6));
    node.connect(gain);
    gain.connect(audioCtx.destination);
    node.onended = () => {
      if (id === nonce) silence();
    };
    const t0 = audioCtx.currentTime;
    button.classList.add("playing");
    $("banner").hidden = false;
    node.start(t0);
    function paint() {
      if (id !== nonce) return;
      const n = Math.floor((audioCtx.currentTime - t0) * 48000);
      const s = segments.find((s) => n >= s.start && n < s.start + s.x.length);
      $("status").textContent = s ? s.name : "次の音へ";
      $("progress").textContent = f(n / 48000) + " / " + f(end / 48000) + " 秒";
      if (s?.sync) {
        const ms = (n - s.start) / 480 + (s.startFrame || 0);
        if (s.sync === "main") move("head", "score", ms / current.frames.length);
        if (s.sync === "tape") move("tapeHead", "tapeGraph", ms / tapeSpan());
        if (s.sync === "ref") {
          move("refHead", "sourceCanvas", ms / (ref.b - ref.a));
          move("heatHead", "refHeat", ms / (ref.b - ref.a));
        }
      }
      playerAnim = requestAnimationFrame(paint);
    }
    paint();
  } catch (err) {
    silence();
    message(err);
  }
}
function params() {
  const options = many("[data-law]")
    .filter(pressed)
    .map((b) => b.dataset.law)
    .join("");
  const use = options.includes("A") && options.includes("P") && !!P.link;
  $("link").disabled = !use;
  $("variants").disabled = !options.includes("A") || !Object.values(A.variants || {}).some((x) => x.enabled);
  if ($("variants").disabled) $("variants").checked = false;
  if (!use) $("link").checked = false;
  $("contrast").disabled = $("direction").disabled = !options.includes("P");
  const v = {
    options,
    speed: +$("speed").value,
    direction: $("direction").value,
    offset: +$("offset").value,
    contrast: +$("contrast").value,
    link: $("link").checked,
    variants: $("variants").checked,
  };
  $("speedOut").textContent = f(v.speed) + " 倍";
  $("contrastOut").textContent = f(v.contrast) + " 倍";
  $("offsetOut").textContent = signed(v.offset, 1) + " 半音";
  return v;
}
const traces = evidence.flatMap((group) => group);
function ensure() {
  clearTimeout(timer);
  const text = $("reading").value,
    knobs = params(),
    id = JSON.stringify([text, knobs]);
  if (current && id === settings) return current;
  silence();
  message("");
  current = null;
  base = null;
  settings = "";
  const data = engine.synthesize(text, model, knobs);
  data.knobs = knobs;
  data.text = text;
  current = data;
  settings = id;
  index = Math.max(
    0,
    data.events.findIndex((v) => v.symbol !== "_"),
  );
  const ns = data.events.filter((e) => e.symbol !== "_");
  let scarce = ns.filter((e) => e.support.n < 3 || e.symbol !== e.requested);
  let missing = ns.filter((e) => e.prev !== "#" && !e.pair);
  const refMatch = evidence.some((group) =>
    (" " + group.map((e) => e.symbol).join(" ") + " ").includes(
      " " + ns.map((e) => e.requested).join(" ") + " ",
    ),
  );
  $("match").textContent =
    (evidence.length
      ? (refMatch ? "同じ音の並びを学習区間で検出" : "学習区間の推定列に全文一致なし") + "　"
      : "") +
    "実例が2件以下か代用 " +
    scarce.length +
    "音　未観測の結び " +
    missing.length +
    "か所　無声化 " +
    ns.filter((e) => e.requested !== e.spelling).length +
    "音";
  $("clock").textContent =
    f(data.frames.length / 100) + "秒　" + ns.length + "音　" + data.frames.length + "コマ";
  $("kindMain").textContent = "FS01　" + (knobs.options || "基本形") + (knobs.link ? " ＋ 連動" : "");
  $("dmNotes").textContent =
    "DM02の値域に収めたのは " +
    data.dm.audit.bounded.length +
    "コマ。無声の指示は " +
    data.dm.audit.unvoiced.length +
    "コマ。AKINA 譜面からの再コンパイル一致を確認。";
  many("#presets [data-preset]").forEach((b) => b.classList.toggle("active", b.dataset.preset === text));
  drawScore();
  cursor(index);
  if ($("gapStudy").open) gapExperiment();
  return data;
}
function gapExperiment() {
  const t = ensure();
  if (!t.gaps) {
    const { code, ...proof } = gap.separateClocks(t.frames, t.code, engine.encode132);
    const audio = sparkless(code, { glottalDepth: 0, plosiveGuard: false, residualScale: 1, seed: 108 });
    t.gaps = { code, audio, proof };
  }
  const { proof } = t.gaps;
  $("gapNotes").textContent =
    "休止以外で周期音が0本　" +
    proof.missing.length +
    "コマ　／　周期音の始まり　" +
    proof.starts.length +
    "か所　／　位相が変わったのは" +
    proof.changed.length +
    "コマの部分音" +
    proof.atoms +
    "個。";
  $("gapProof").textContent = JSON.stringify(
    {
      読み: t.text,
      条件: t.knobs,
      時刻: "0から始まる10 ms単位",
      周期音が0本: proof.missing,
      数え始め: proof.starts,
      位相の変化: proof.changed,
    },
    null,
    2,
  );
  return t;
}
$("gapStudy").ontoggle = () => {
  if ($("gapStudy").open) run(gapExperiment);
};
all("#gapActions button", (b) =>
  run(() => {
    const t = gapExperiment(),
      left = { name: "位相をつなぐ", x: t.audio, sync: "main" },
      right = { name: "途切れたら位相を数え直す", x: t.gaps.audio, sync: "main" };
    if (b.id === "gapWav") return save("restart.wav", wav(t.gaps.audio), "audio/wav");
    if (b.id === "gapKoe") return save("restart.koe", t.gaps.code);
    listen(b, b.id === "gapPair" ? [left, right] : [b.id === "gapPlay" ? right : left]);
  }),
);

function plain() {
  return (base ??= engine.synthesize(current.text, model, {
    options: "",
    speed: current.knobs.speed,
    offset: current.knobs.offset,
  }));
}
function dm() {
  return (current.stems ??= engine.instrument(current.dm));
}
function run(fn) {
  try {
    fn();
  } catch (err) {
    message(err);
  }
}
function change() {
  silence();
  clearTimeout(timer);
  params();
  message("");
  timer = setTimeout(() => run(ensure), 120);
}
all("[data-law]", (b) => {
  setPressed(b, !pressed(b));
  change();
});
["speed", "offset", "contrast", "link", "direction", "variants"].forEach((key) =>
  $(key).addEventListener("input", change),
);
$("reading").addEventListener("input", (e) => {
  if (!e.isComposing) change();
});
$("reading").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) $("say").click();
});
$("reset").onclick = () => {
  many("[data-law]").forEach((b) => setPressed(b, true));
  $("link").checked = false;
  $("variants").checked = false;
  for (const [k, v] of Object.entries({ speed: 1, offset: 0, contrast: 1, direction: "auto" }))
    $(k).value = v;
  change();
};
function audition(button, k) {
  run(() => {
    const t = ensure(),
      main = { name: "🍎 今の設定　Genesis FS01", x: t.audio, sync: "main" };
    const basic = () => ({ name: "🦍 音ごとの基本形　Genesis FS01", x: plain().audio });
    if (k === "main") listen(button, [main]);
    if (k === "plain") listen(button, [basic()]);
    if (k === "pair") listen(button, [basic(), main]);
    if (k === "dm") listen(button, [{ name: "🎺 AKINA　DM02", x: dm().full, sync: "main" }]);
  });
}
$("say").onclick = () => audition($("say"), "main");
all("[data-sound]", (b) => audition(b, b.dataset.sound));
presets.forEach((s) => {
  const b = elem("button", s);
  b.dataset.preset = s;
  b.onclick = () => {
    $("reading").value = s;
    run(ensure);
  };
  $("presets").append(b);
});
$("wave").onclick = () => run(() => save("genesis.wav", wav(ensure().audio), "audio/wav"));
$("dmWave").onclick = () =>
  run(() => {
    ensure();
    save("akina.wav", wav(dm().full), "audio/wav");
  });
$("koe").onclick = () => run(() => save("genesis.koe", ensure().code));
$("akina").onclick = () => run(() => save("body.akina", ensure().dm.score, "text/plain"));
$("trace").onclick = () =>
  run(() => {
    const { text, events, frames, knobs, dm } = ensure();
    save(
      "trace.json",
      JSON.stringify({ text, knobs, events, frames, dmAudit: dm.audit }),
      "application/json",
    );
  });
for (const [k, desc] of [
  ["vt_per", "声道の周期音"],
  ["vt_breath", "声道の息"],
  ["cloud_per", "高域の周期音"],
  ["three", "周期・息の3系統の和"],
  ["cloud_noi", "高域の雑音"],
  ["air_noi", "空気音"],
  ["vfric_rel", "摩擦と解放"],
  ["unv_ola", "無声部"],
  ["four", "雑音側の4系統の和"],
]) {
  const b = elem("button");
  b.append(elem("b", desc), elem("small", k));
  b.lastChild.style.display = "block";
  b.onclick = () =>
    run(() => {
      ensure();
      const s = dm();
      listen(b, [{ name: "AKINA　" + desc, x: s.tracks[k] || s[k], sync: "main" }]);
    });
  $("stems").append(b);
}

// All times are in 10 ms hops. Keep one set of margins for the canvas,
// pointer, cursor and the Web Audio playhead.
const leftPad = 46,
  rightPad = 12;
const limit = (n, a, b) => Math.max(a, Math.min(n, b));
function plot(id, h) {
  const cv = $(id),
    w = cv.clientWidth;
  if (!w) return null;
  const ratio = window.devicePixelRatio || 1;
  cv.width = Math.round(w * ratio);
  cv.height = Math.round(h * ratio);
  cv.style.height = h + "px";
  const ctx = cv.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.lineJoin = "round";
  const len = w - leftPad - rightPad;
  const X = (t) => leftPad + t * len;
  function rect(t, u, y, dy, color) {
    ctx.fillStyle = color;
    ctx.fillRect(X(t), y, (u - t) * len, dy);
  }
  function text(s, x, y, col = C[3], px = 12, align = "right") {
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = col;
    ctx.font = "500 " + px + "px system-ui,sans-serif";
    ctx.fillText(s, x, y);
  }
  function axis(y1, y2, min, max, ticks, color = C[3]) {
    const Y = (t) => y2 - limit((t - min) / (max - min), 0, 1) * (y2 - y1);
    for (const v of ticks) {
      rect(0, 1, Y(v), 1, "#2a3a49");
      text(String(v), leftPad - 9, Y(v), color, 11);
    }
    return Y;
  }
  function path(seq, Y, color, center = true) {
    ctx.beginPath();
    let start = true;
    seq.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) {
        start = true;
        return;
      }
      const x = X(center ? (i + 0.5) / seq.length : i / (seq.length - 1)),
        y = Y(v);
      if (start) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + 0.1, y);
        start = false;
      } else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.stroke();
  }
  function ticks(n, at, y) {
    const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000].find((k) => (k * len) / n > 65) || 3000;
    for (let t = 0; t < n; t += step) {
      if (X(t / n) > w - 30) continue;
      text(f((t + at) * 0.01, 2) + "s", X(t / n), y, C[3], 11, "center");
    }
  }
  function phones(events, n, at = 0) {
    text("音素", leftPad - 9, 20);
    let end = 0;
    for (const [j, e] of events.entries()) {
      const x = (e.lo - at) / n,
        z = (e.hi - at) / n;
      if (e.symbol === "_") continue;
      const mid = X((x + z) / 2);
      const rare = e.support && (e.support.n < 3 || e.symbol !== e.requested);
      rect(x, z, 4, 31, rare ? "#502a40" : j % 2 ? "#183346" : "#1d4151");
      rect(x, x + 1 / len, 4, h - 33, "#ffffff12");
      if (mid - end > 7 * e.symbol.length + 4) {
        text(e.symbol, mid, 20, rare ? "#ffb6cc" : C[4], 13, "center");
        end = mid + 3 * e.symbol.length;
      }
    }
  }
  return { ctx, X, rect, path, axis, ticks, text, phones, len, w };
}
function move(id, canvasid, ratio) {
  $(id).style.left = leftPad + limit(ratio, 0, 1) * ($(canvasid).clientWidth - leftPad - rightPad) + "px";
}
function selectCanvas(id, byClick, byArrow) {
  const cv = $(id);
  cv.tabIndex = 0;
  cv.onclick = (e) => {
    const pos =
      (e.clientX - cv.getBoundingClientRect().left - leftPad) / (cv.clientWidth - leftPad - rightPad);
    silence();
    byClick(limit(pos, 0, 0.99999999));
  };
  cv.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    silence();
    byArrow(e.key === "ArrowRight" ? 1 : -1);
  };
}
function drawScore() {
  if (!current) return;
  const p = plot("score", 240);
  if (!p) return;
  const frames = current.frames;
  p.phones(current.events, frames.length);
  p.text("Hz", leftPad - 9, 46, C[0]);
  p.text("dB", leftPad - 9, 142, C[1]);
  const m = frames.reduce((v, q) => (q ? Math.max(v, q.hz) : v), 0);
  const step = Math.max(100, Math.ceil(m / 300) * 100);
  const hz = p.axis(54, 127, 0, 3 * step, [step, step * 2, step * 3], C[0]);
  const db = p.axis(155, 210, -80, 0, [-80, -40, 0], C[1]);
  p.path(
    frames.map((q) => q?.hz),
    hz,
    C[0],
  );
  p.path(
    frames.map((q) => q?.row[140]),
    db,
    C[1],
  );
  p.ticks(frames.length, 0, 228);
}
const modeName = { pooled: "全体", level: "一定", fall: "下降", rise: "上昇" };
function cursor(i) {
  if (!current) return;
  const es = current.events;
  index = limit(i, 0, es.length - 1);
  const e = es[index],
    m = Math.floor((e.lo + e.hi - 1) / 2);
  const ms = (e.hi - e.lo) * 10;
  const v = current.frames[m];
  $("prev").disabled = index === 0;
  $("next").disabled = index === es.length - 1;
  move("head", "score", (m + 0.5) / current.frames.length);
  $("cursorInfo").textContent =
    (v ? e.kana + "　" + e.prev + " → " + e.symbol + " → " + e.post : "無音") +
    "　" +
    e.lo * 10 +
    " – " +
    e.hi * 10 +
    " ms";
  if (!v) {
    tips("eventInfo", [["間", ms + " ms", "次の区間で前の音の影響をリセット"]]);
    $("raw").textContent = JSON.stringify(e, null, 2);
    return;
  }
  const dur = e.duration_keys.map((k) => [k, U.effects[k]]);
  const gain = f(v.row[140], 1) + " dB";
  const direct = e.requested === e.symbol;
  const neighbours = [
    e.prev === "#" ? "句頭" : "前から " + e.pair + " 件",
    e.post === "#" ? "句末" : "次へ " + e.nextPair + " 件",
  ];
  const ev = traces.filter((t) => t.symbol === e.symbol);
  const pair = (s) => ({ ...s, lo_ms: s.lo * 10, hi_ms: s.hi * 10 });
  tips("eventInfo", [
    [
      "発話　" + e.symbol + " の基準 " + U.centres[e.symbol] * 10 + " ms",
      ms + " ms",
      dur.length + " 個の長さ補正　速さ " + f(current.knobs.speed) + " 倍",
    ],
    [
      "発音　" + neighbours.join("　"),
      direct ? "実例 " + e.support.n + " 件" : e.requested + " を " + e.symbol + " で代用",
      e.release
        ? "破裂候補　開始から " + e.release.offset * 10 + " ms"
        : "直前の形に掛ける係数　" + (e.retention ? f(e.retention[0], 3) : "なし"),
    ],
    [
      "韻律　" + modeName[e.mode] + "・中央の指示",
      f(v.hz, 1) + " Hz　" + gain,
      "無声部でも高さ指示を保持。周期音を出す量は別に制御。",
    ],
  ]);
  $("raw").textContent = JSON.stringify(
    {
      event: e,
      duration: dur,
      articulation: e.contact_keys.map((k) => [k, A.effects[k].n]),
      centralFrame: m,
      parameters: v,
      examples: ev.map(pair),
    },
    null,
    2,
  );
}
selectCanvas(
  "score",
  (t) => {
    if (!current) return;
    cursor(current.events.findIndex((e) => e.hi > t * current.frames.length));
  },
  (j) => cursor(index + j),
);
$("prev").onclick = () => {
  silence();
  cursor(index - 1);
};
$("next").onclick = () => {
  silence();
  cursor(index + 1);
};
$("around").onclick = () =>
  run(() => {
    const t = ensure(),
      e = t.events[index],
      startFrame = Math.max(0, e.lo - 35);
    const x = t.audio.slice(startFrame * 480, (e.hi + 35) * 480);
    for (let i = 0; i < 240 && i < x.length / 2; i++) {
      x[i] *= i / 240;
      x[x.length - 1 - i] *= i / 240;
    }
    listen($("around"), [{ name: "🍎 選択した音と前後350 ms", x, sync: "main", startFrame }]);
  });
function drawReference() {
  if (!ref) return;
  const p = plot("sourceCanvas", 300);
  if (!p) return;
  const h = plot("refHeat", 343);
  const palette = [
    [10, 21, 33],
    [52, 80, 137],
    [53, 171, 172],
    [255, 241, 175],
  ];
  const ramp = Array.from({ length: 256 }, (_, i) => {
    const x = (i * 3) / 255,
      k = Math.min(2, Math.floor(x));
    return (
      "rgb(" + palette[k].map((v, j) => Math.round(v + (palette[k + 1][j] - v) * (x - k))).join(",") + ")"
    );
  });
  for (const [k, id] of ["source", "replay", "clocked"].entries()) {
    const a = ref.spectra[id],
      top = 7 + 106 * k;
    h.text(["録音", "実測", "長さ"][k], 37, top + 48, C[4], 13);
    for (let i = 0; i < a.length; i++) {
      const x0 = h.X(i / a.length),
        x1 = h.X((i + 1) / a.length);
      a[i].forEach((db, j) => {
        h.ctx.fillStyle = ramp[limit(Math.round(((db + 90) * 255) / 65), 0, 255)];
        h.ctx.fillRect(x0, top + 4 * (23 - j), x1 - x0 + 0.35, 4.1);
      });
    }
  }
  h.ticks(ref.rows.length, ref.a, 330);
  p.phones(ref.events, ref.rows.length, ref.a);
  const peak = Math.max(...ref.rows.map((q) => Math.max(q.raw, q.dio)));
  const step = Math.max(100, Math.ceil(peak / 400) * 100);
  const hz = p.axis(61, 180, 0, 4 * step, [0, step, 2 * step, 3 * step, 4 * step]);
  const db = p.axis(215, 268, -80, 0, [-80, -40, 0], C[1]);
  p.text("Hz", 37, 46);
  p.text("dB", 37, 201, C[1]);
  ref.rows.forEach((r, j) => {
    if (r.agree) p.rect(j / ref.rows.length, (j + 1) / ref.rows.length, 54, 130, "#65e5be17");
  });
  p.path(
    ref.rows.map((q) => q.raw || null),
    hz,
    C[2],
  );
  p.path(
    ref.rows.map((q) => q.dio || null),
    hz,
    C[0],
  );
  p.path(
    ref.rows.map((q) => q.db),
    db,
    C[1],
  );
  p.ticks(ref.rows.length, ref.a, 288);
}
function refCursor(j) {
  if (!ref) return;
  refIndex = limit(j, 0, ref.rows.length - 1);
  const r = ref.rows[refIndex],
    t = refIndex + ref.a;
  const item = ref.events.find((e) => e.hi > t);
  move("refHead", "sourceCanvas", (refIndex + 0.5) / ref.rows.length);
  move("heatHead", "refHeat", (refIndex + 0.5) / ref.rows.length);
  $("refPrev").disabled = refIndex === 0;
  $("refNext").disabled = refIndex === ref.rows.length - 1;
  $("refTitle").textContent =
    t * 10 + " ms　" + item.symbol + "　" + (r.agree ? "音高の一致条件を通過" : "高さを保留");
  const pitch = (v) => (v ? f(v, 3) + " Hz" : "候補なし");
  tips("refMeta", [
    ["DIO＋精密化", pitch(r.dio), "録音の音量　" + f(r.db, 2) + " dB"],
    ["Neon 折り返し前", pitch(r.raw), "折り返し後　" + pitch(r.folded)],
    ["Neon DM02 記録値", pitch(r.encoded), "下表は折り返す前の相関の山"],
  ]);
  table(
    "candidateTable",
    ["遅れのサンプル数", "周波数換算　Hz", "自己相関"],
    r.candidates.map((a) => [a.lag, String(a.hz), String(a.corr)]),
  );
  if (!r.candidates.length) $("candidateTable").replaceChildren(elem("p", "相関の山の記録なし", "hint"));
  $("rawRef").textContent = JSON.stringify({ event: item, row: r }, null, 2);
  table(
    "spectrumTable",
    ["Hz", "🍎 録音", "🦍 実測", "🎺 長さ"],
    Array.from({ length: 24 }, (_, i) => [
      i * 500 + " – " + (i + 1) * 500,
      ...["source", "replay", "clocked"].map((k) => f(ref.spectra[k][refIndex][i], 4)),
    ]),
  );
}
function referenceChoice(i) {
  ref = references[i];
  many("[data-excerpt]").forEach((b) => setPressed(b, +b.dataset.excerpt === i));
  $("refPeriod").textContent = f(ref.a / 100) + " – " + f(ref.b / 100) + " 秒";
  const trend = ref.trend == null ? "判定保留" : signed(ref.trend) + " 半音";
  $("refGap").textContent =
    "🦍 の再合成で DIO 候補がないところは仮に290 Hzとして周期音を止める。下のボタンでは周期音が消えた後の位相を比較。" +
    ref.restart_audit.changed.length +
    "コマで位相が変わる。";
  $("refNotes").textContent =
    "区間前後の高さの差　" +
    trend +
    "。" +
    (ref.reading ? "🐼 は「" + ref.reading + "」を初期設定で合成し、長さも自力で決める。" : "") +
    "🍎🦍🎺 は録音の同じ時刻。薄い緑は二つの高さ候補が近く、音量と相関も条件を満たしたコマ。🦍 は保留中の DIO 候補も使う。";
  refIndex = Math.max(
    0,
    ref.rows.findIndex((q) => q.agree),
  );
  document.querySelector('[data-ref="rules"]').hidden = $("openPhrase").hidden = !ref.reading;
  if (active === "source") refresh();
}
if (ref) {
  for (const [i, a] of references.entries()) {
    const b = elem("button", a.reading || f(a.a / 100) + " 秒から");
    b.dataset.excerpt = i;
    b.onclick = () => {
      silence();
      referenceChoice(i);
    };
    $("refList").append(b);
  }
  $("refPrev").onclick = () => {
    silence();
    refCursor(refIndex - 1);
  };
  $("refNext").onclick = () => {
    silence();
    refCursor(refIndex + 1);
  };
  for (const id of ["sourceCanvas", "refHeat"])
    selectCanvas(
      id,
      (t) => refCursor(Math.floor(t * ref.rows.length)),
      (i) => refCursor(refIndex + i),
    );
  const packet = (b) => {
    const k = b.dataset.ref;
    const x = k === "rules" ? engine.synthesize(ref.reading, model).audio : unpack(ref[k]);
    return { name: b.querySelector("strong").textContent, x, sync: k === "rules" ? null : "ref" };
  };
  all("[data-ref]", (b) => run(() => listen(b, [packet(b)])));
  $("refAll").onclick = () =>
    run(() =>
      listen(
        $("refAll"),
        many("[data-ref]")
          .filter((b) => !b.hidden)
          .map(packet),
      ),
    );
  $("refRestart").onclick = () =>
    run(() =>
      listen($("refRestart"), [
        { name: "🦍 再合成　位相をつなぐ", x: unpack(ref.replay), sync: "ref" },
        { name: "🦍 再合成　途切れたら数え直す", x: unpack(ref.restart), sync: "ref" },
      ]),
    );

  $("openPhrase").onclick = () => {
    $("reading").value = ref.reading;
    document.querySelector('[data-tab="make"]').click();
    run(ensure);
    $("reading").focus();
  };
  referenceChoice(0);
} else document.querySelector('[data-tab="source"]').hidden = true;

const familyLabel = {
  vow: "母音",
  nasal: "鼻音",
  stop: "閉鎖・破裂",
  fric: "摩擦・破擦",
  glide: "わたり音・ら行",
  silent: "促音・無声化母音",
  other: "その他",
};
function describe() {
  const groups = [];
  for (const [which, src] of [
    ["学習", stats.landmarks],
    ["検証", report?.vowels],
  ]) {
    if (!src) continue;
    for (const [zone, label] of [
      ["middle", "途中"],
      ["end", "最後"],
    ]) {
      const g = src.all["all|" + zone];
      if (g) groups.push([which + "　" + label, g.n, g.ms, g["above-50"], g.agreed_ms, signed(g.tail_db, 2)]);
    }
  }
  if (groups.length)
    table(
      "endings",
      ["位置", "件数", "全長　ms", "−50 dBFS 以上　ms", "高さ採用　ms", "終端の強さ　dB"],
      groups,
    );
  else $("endings").parentElement.querySelector("#endings+p").hidden = true;
  const info = stats.clocks;
  if (info)
    $("clocks").textContent =
      "二つの推定器がともに高さを出した " +
      info.both +
      " コマのうち、0.75半音を超える不一致は " +
      info.outside +
      " コマ。約1オクターブ差はそのうち " +
      info.octave_at.length +
      " コマ。片方だけが高さを出した " +
      info.single +
      " コマも保留。";
  const labels = Object.entries(A.variants || {}).map(([key, v]) => [
    key.split("|").join(" → "),
    v.runs,
    v.positive + " / " + v.total,
    v.enabled ? "候補" : "保留",
  ]);
  if (labels.length)
    table("voicing", ["音の並び", "条件に合う区間数", "条件に合う音 / 全音", "無声化"], labels);
  else $("voicing").textContent = "反復した無声化の候補なし";
  const v = report?.variants;
  if (v)
    $("voiceCheck").textContent =
      "検証区間では対象 " +
      v.n +
      " 音、候補 " +
      v.selected +
      " 音。条件と一致 " +
      v.hit +
      "、過剰 " +
      v.false_alarm +
      "、取り逃し " +
      v.miss +
      "。";
}
const vowelJP = { a: "あ", i: "い", u: "う", e: "え", o: "お" };
const orderName = (a, b) => "え" + vowelJP[a] + vowelJP[b] + "い";
for (const [i, { a, b }] of stats.order.entries()) {
  const q = elem("option", orderName(a, b) + " / " + orderName(b, a));
  q.value = i;
  if (a === "a" && b === "u") q.selected = true;
  $("swapSelect").append(q);
}
function drawOrder() {
  const q = stats.order[+$("swapSelect").value],
    p = plot("swapGraph", 188);
  if (!p || !q) return;
  const line = q.memory.suffix_db,
    full = q.neighbors.suffix_db;
  const peak = Math.max(1, Math.ceil(Math.max(...line, ...full)));
  const y = p.axis(25, 150, 0, peak, [0, peak / 2, peak]);
  p.text("dB", 36, 11);
  p.path(line, y, C[0], false);
  p.path(full, y, C[1], false);
  [5, 20, 35, 50, 65, 80, 95].forEach((v, i) =>
    p.text(v + "%", p.X(i / 6), 170, C[3], 11, i === 6 ? "right" : "center"),
  );
  $("swapNote").textContent =
    "持ち越しだけなら " +
    f(line[0], 3) +
    " → " +
    f(line.at(-1), 3) +
    " dB。前後の補正込みで " +
    f(full[0], 3) +
    " → " +
    f(full.at(-1), 3) +
    " dB。先頭の「え」にも " +
    f(q.neighbors.prefix_db, 3) +
    " dB の差。";
}
$("swapSelect").onchange = () => {
  silence();
  drawOrder();
};
$("swapPlay").onclick = () =>
  run(() => {
    const { a, b } = stats.order[+$("swapSelect").value];
    listen(
      $("swapPlay"),
      [orderName(a, b), orderName(b, a)].map((name) => ({
        name,
        x: engine.synthesize(name, model, { options: "A", fixed: 10 }).audio,
      })),
    );
  });
function rules() {
  describe();
  const s = model.support;
  const pairs = Object.keys(A.pairs).filter((k) => !k.startsWith("#"));
  $("scopeText").textContent =
    s.runs +
    "区間から " +
    s.events +
    " 音を仮に区切った。録音の音量を変えても同じ記号が近くに出たのは " +
    s.agreed +
    " 音。前後の境界を調整したのは " +
    s.moved +
    " 音。区間をまたがない隣同士の組は " +
    pairs.length +
    " 通り。3回以上現れたのは " +
    pairs.filter((k) => A.pairs[k] >= 3).length +
    " 通り。";
  $("gapInfo").textContent =
    "短い間の指示は " +
    f(U.short * 10, 0) +
    " ms　実例 " +
    U.evidence[0] +
    " 件。長い間は " +
    f(U.long * 10, 0) +
    " ms　実例 " +
    U.evidence[1] +
    " 件。どちらにも割り当てなかった間は " +
    U.unassigned +
    " 件。無音の長さや句読点の位置は確定していない。実例がない区分は固定値を使用。";
  const rows = Object.keys(A.targets).sort((a, b) => A.counts[b].n - A.counts[a].n);
  table(
    "durations",
    ["音素候補", "基準　ms", "件数", "音量を変えて一致", "重みの合計", "後続の種類"],
    rows.map((s) => [
      s,
      U.centres[s] * 10,
      A.counts[s].n,
      A.counts[s].agreed,
      f(A.counts[s].mass),
      pairs.filter((k) => k.startsWith(s + "|")).length,
    ]),
  );
  table(
    "carry",
    ["音の種類", "件数", "5%", "20%", "35%", "50%", "65%", "80%", "95%"],
    Object.entries(A.memory)
      .sort((a, b) => b[1].n - a[1].n)
      .map(([k, v]) => [familyLabel[k] || k, v.n, ...v.k.map((x) => f(x, 3))]),
  );
  $("pitchInfo").textContent =
    "安定した高さ候補は全体で " +
    s.pitch_frames +
    " コマ。始めと終わりを比べた下降・同じ高さの例 " +
    (P.modes.fall?.n ?? "不足") +
    "、上昇例 " +
    (P.modes.rise?.n ?? "不足") +
    "。判定保留 " +
    P.unclassified +
    " 区間。上段は Hz、下段は各音の強さに足す dB。";
  if (P.link) {
    table(
      "links",
      ["母音", "高さと強さの組数", "相関", "1半音あたりの dB"],
      Object.entries(P.link.by_phone).map(([s, v]) => [s, v.n, f(v.corr, 4), signed(v.slope, 4)]),
    );
  } else $("links").textContent = "連動の推定に足りる観測なし";
}
function drawRules() {
  const p = plot("contour", 250);
  if (!p) return;
  const arr = ["pooled", "fall", "rise"].map((v) => P.modes[v]?.knots);
  const hz = (st) => 220 * 2 ** (st / 12);
  const range = arr.filter(Boolean).flat();
  const a = Math.max(0, Math.floor(Math.min(...range.map((q) => hz(q[0]))) / 25) * 25 - 25);
  const b = Math.ceil(Math.max(...range.map((q) => hz(q[0]))) / 25) * 25 + 25;
  const c = Math.max(3, Math.ceil(Math.max(...range.map((q) => Math.abs(q[1])))));
  p.text("Hz", 37, 11);
  p.text("dB", 37, 120);
  const y1 = p.axis(23, 102, a, b, [a, (a + b) / 2, b]);
  const y2 = p.axis(137, 211, -c, c, [-c, 0, c]);
  arr.forEach((s, i) => {
    if (!s) return;
    p.path(
      s.map((q) => hz(q[0])),
      y1,
      C[i],
      false,
    );
    p.path(
      s.map((q) => q[1]),
      y2,
      C[i],
      false,
    );
  });
  [0, 0.25, 0.5, 0.75, 1].forEach((t) =>
    p.text(t * 100 + "%", p.X(t), 234, C[3], 12, t === 1 ? "right" : "center"),
  );
}
const metric = {
  duration_ms: ["発話　長さ　ms", "round0", "round1"],
  shape_db: ["発音　輪郭　dB", "shape0", "shape1"],
  onset_db: ["発音　出だしの輪郭　dB", "attack0", "attack1"],
  motion_db: ["発音　輪郭の変化　dB", "motion0", "motion1"],
  pitch_st: ["韻律　高さ　半音", "st0", "st1"],
  gain_db: ["韻律　強さ　dB", "level1", "levelp"],
  joint_level_db: ["発音＋韻律　強さ　dB", "level0", "levelp"],
  aperiodic: ["発音　非周期の割合", "ap0", "ap1"],
  tract_hz: ["発音　DM02 共鳴　Hz", "body0", "body1"],
  stop_ms: ["破裂候補　時刻　ms", "burst0", "burst1"],
  stop_rise_db: ["破裂候補　高域の立ち上がり　dB", "rise0", "rise1"],
  link_db: ["連動追加　輪郭　dB", "shapep", "shapel"],
};
const labelWave = {
  spectrum: "帯域の強さ",
  shape: "平均を除いた輪郭",
  change: "帯域の時間変化",
  rise: "破裂候補の高域の立ち上がり",
  peak: "破裂候補の時刻",
};
const deltaCell = (x, n = 3) => [signed(x, n), x > 0 ? "worse" : x < 0 ? "better" : ""];
function differences(id, data, decode, unit = "音数") {
  const rows = [];
  for (const [k, res] of Object.entries(data)) {
    if (!res) continue;
    const r = res;
    rows.push([
      decode(k),
      r.n,
      f(r.base, 3),
      f(r.tested, 3),
      deltaCell(r.delta),
      signed(r.interval[0], 3) + " ～ " + signed(r.interval[1], 3),
      r.wins + " / " + r.losses + " / " + r.ties,
      signed(r.worst_tenth, 3),
    ]);
  }
  if (!rows.length) {
    $(id).textContent = "対象なし";
    return;
  }
  table(
    id,
    ["誤差の項目", unit, "比較先", "規則あり", "差", "差の幅", "勝 / 負 / 同", "差の大きい側10%"],
    rows,
  );
}
let selectedSet = "proposed";
function showFailures() {
  const def = metric[$("failType").value];
  if (!def) return;
  const [, a, b] = def;
  const differences = report.details.filter(
    (r) =>
      !r.reason &&
      !r.proxy &&
      r[a] != null &&
      r[b] != null &&
      (selectedSet === "proposed" || (r.trust >= 0.5 && r.label_pair)),
  );
  differences.sort((x, y) => y[b] - y[a] - x[b] + x[a]);
  const worst = differences.filter((r) => r[b] - r[a] > 1e-9);
  if (!worst.length) {
    $("failures").textContent = "この条件で誤差が増えた例はありません。対象 " + differences.length + " 音。";
    return;
  }
  table(
    "failures",
    ["開始　秒", "音の並び", "比較先", "規則あり", "差", "信頼の重み"],
    worst.map((r) => [
      f(r.at / 100 + (report.test?.[0] ?? 0) / 48000),
      r.prev + " → " + r.symbol + " → " + r.post,
      f(r[a], 4),
      f(r[b], 4),
      deltaCell(r[b] - r[a], 4),
      f(r.trust, 3),
    ]),
  );
}
function showReport(key) {
  selectedSet = key;
  many("[data-set]").forEach((b) => setPressed(b, key === b.dataset.set));
  differences("summary", report[key], (k) => metric[k]?.[0] || k);
  showFailures();
}
function showSounds(key) {
  const d = report.rendered[key];
  many("[data-device]").forEach((b) => setPressed(b, key === b.dataset.device));
  differences("waveResult", d.fixed, (k) => {
    const [name, q] = k.split("_");
    return (
      { AP: "発音＋韻律", A: "発音", P: "韻律" }[q] +
      "　" +
      (labelWave[name] || name) +
      (name === "peak" ? "　ms" : "　dB")
    );
  });
  differences(
    "freeResult",
    d.unwarped,
    (k) => {
      const [name, q] = k.split("_");
      return (
        { AP: "発音＋韻律", U: "発話", UAP: "三つ全部" }[q] +
        "　" +
        { end: "区間長　ms", prefix: "共通部分　dB", union: "長い方まで　dB" }[name]
      );
    },
    "区間数",
  );
  $("noiseDetails").hidden = key !== "fs01";
  const seeds = Object.entries(report.rendered.seeds);
  table(
    "seeds",
    ["項目", ...seeds.map(([k]) => "種 " + k)],
    Object.entries(labelWave).map(([name, label]) => [
      label + (name === "peak" ? "　ms" : "　dB"),
      ...seeds.map(([, q]) => (q[name] ? deltaCell(q[name].delta, 4) : "—")),
    ]),
  );
}
all("[data-device]", (b) => showSounds(b.dataset.device));
function results() {
  if (!report) {
    document.querySelector('[data-tab="result"]').hidden = true;
    return;
  }
  const s = report.support;
  const scope = report.test?.length
    ? "録音 " + f(report.test[0] / 48000) + " ～ " + f(report.test[1] / 48000) + " 秒。"
    : "";
  $("scopeReport").textContent =
    scope +
    s.runs +
    "区間、採点または代用した音の合計 " +
    f(report.details.reduce((n, e) => n + (e.duration || 0), 0) / 100) +
    " 秒。推定 " +
    s.labelled +
    " 音。採点対象 " +
    s.scored +
    "、代用 " +
    s.proxy +
    "、未対応の組に含まれる音 " +
    s.missing +
    "。発話は長さを予測。発音と韻律は長さを実測に固定。韻律には方向を教えず、全体の曲線を使用。";
  for (const [name, key] of [
    ["全対象 " + s.scored + " 音", "proposed"],
    ["音量を変えて一致・重み0.5以上 " + s.confident + " 音", "sensitivity"],
  ]) {
    const b = elem("button", name);
    b.dataset.set = key;
    b.onclick = () => showReport(key);
    $("filters").append(b);
  }
  showSounds("fs01");
  for (const [name, [label]] of Object.entries(metric)) {
    if (!report.proposed[name]) continue;
    const opt = elem("option", label);
    opt.value = name;
    $("failType").append(opt);
  }
  $("failType").onchange = showFailures;
  $("receipt").onclick = () => save("verification.json", JSON.stringify(report), "application/json");
  showReport("proposed");
}
// Post-verification playback. Use the same contextual decoder output as listening.py.
// Never send a held-out phone, candidate pitch, time or waveform to the kana keyboard.
const tapes = stats.replay || [];
let take,
  selection = 0;
const piece = () => $("tapeMode").value;
const tapeNames = {
  source: "🍎 配信の録音",
  basic: "🦍 学習した基本形",
  free: "🦍 基本形の長さ",
  A: "🎺 発音だけ",
  P: "🎺 韻律だけ",
  AP: "🎺 発音と韻律",
  UAP: "🎺 三つ全部",
};
function chooseTake(t, i, op) {
  silence();
  take = t;
  if (op) $("tapeMode").value = op;
  $("tapeList").value = String(take.group);
  selection = limit(i, 0, take.events.length - 1);
  if (active === "result") drawTape();
}
function tapeAudio(b) {
  const key = b.dataset.tape;
  const plainKey = piece() === "UAP" ? "free" : "basic";
  const order =
    key === "all"
      ? ["source", plainKey, piece()]
      : [key === "applied" ? piece() : key === "basic" ? plainKey : key];
  const packets = order.map((k) => {
    const x = unpack(take.audio[k]);
    // Fade only the cut ends on playback to avoid a click from a nonzero cut.
    // Error measurements and the stored excerpt remain unmodified.
    const n = Math.min(144, Math.floor(x.length / 2));
    for (let j = 0; j < n; j++) {
      x[j] *= j / n;
      x[x.length - j - 1] *= j / n;
    }
    return { name: tapeNames[k], x, sync: "tape" };
  });
  listen(b, packets);
}
function tapeSpan() {
  const op = piece();
  return Math.max(
    take.n,
    take.controls[op].hz.length,
    take.controls[op === "UAP" ? "free" : "basic"].hz.length,
  );
}
function drawTape() {
  if (!take) return;
  const op = piece(),
    basic = take.controls[op === "UAP" ? "free" : "basic"],
    law = take.controls[op];
  const focus = take.events[selection],
    at = focus.at;
  const clocked = op !== "UAP";
  const detail = report.details.find((e) => e.at === at);
  const speaker = report.rendered.fs01;
  const v = speaker.events.find((e) => e.at === at),
    run = speaker.runs.find((q) => q.at === take.at);
  const time = f((take.start + focus.lo) / 100);
  $("tapePrev").disabled = !selection;
  $("tapeNext").disabled = selection + 1 === take.events.length;
  $("takeId").textContent = "録音　" + f(take.start / 100) + " – " + f((take.start + take.n) / 100) + " 秒";
  $("tapeOriginal").textContent = take.n * 10 + " ms　音素候補 " + take.events.length + " 個";
  $("tapeBasic").textContent = (clocked ? "長さ固定　" : "音別の長さ　") + basic.hz.length * 10 + " ms";
  $("tapeLabel").textContent = tapeNames[op];
  $("tapeLength").textContent = (clocked ? "長さ固定　" : "予測した長さ　") + law.hz.length * 10 + " ms";
  $("tapePhone").textContent =
    time +
    " 秒　" +
    (take.events[selection - 1]?.symbol || "#") +
    " → " +
    focus.symbol +
    " → " +
    (take.events[selection + 1]?.symbol || "#");
  const p = plot("tapeGraph", 265);
  if (!p) return;
  const span = tapeSpan();
  const x = focus.lo / span,
    uplen = law.lengths.slice(0, selection).reduce((a, b) => a + b, 0);
  p.rect(x, focus.hi / span, 37, 198, "#7e738543");
  if (!clocked) p.rect(uplen / span, (uplen + law.lengths[selection]) / span, 228, 7, C[1]);
  p.phones(take.events, span);
  const peak = Math.max(...take.pitch, ...law.hz, ...basic.hz);
  const inc = Math.max(100, Math.ceil(peak / 300) * 100);
  const pitchY = p.axis(53, 134, 0, inc * 3, [inc, 2 * inc, 3 * inc]);
  const dbY = p.axis(159, 224, -80, 0, [-80, -40, 0]);
  p.text("Hz", 37, 42);
  p.text("dB", 37, 149);
  const plotLine = (values, fn, k) => p.path(values.concat(Array(span - values.length).fill(null)), fn, C[k]);
  for (const [pitch, level, c] of [
    [basic.hz, basic.db, 2],
    [law.hz, law.db, 1],
    [take.pitch, take.level, 0],
  ]) {
    plotLine(pitch, pitchY, c);
    plotLine(level, dbY, c);
  }
  p.ticks(span, take.start, 248);
  move("tapeHead", "tapeGraph", (focus.lo + focus.hi) / (2 * span));
  const suffix = { A: "1", P: "t", AP: "p" }[op];
  const error = (a, b, k, unit) => [
    k,
    f(a, 2) + " → " + f(b, 2) + " " + unit,
    "誤差の増減　" + signed(b - a, 3) + " " + unit,
  ];
  const t =
    clocked && v
      ? [
          error(v.spectrum0, v["spectrum" + suffix], "帯域の強さ", "dB"),
          error(v.shape0, v["shape" + suffix], "平均を除いた輪郭", "dB"),
          v.rise0 != null
            ? error(v.rise0, v["rise" + suffix], "破裂の上がり幅", "dB")
            : detail.st0 != null
              ? error(detail.st0, op === "A" ? detail.st0 : detail.st1, "高さの指示", "半音")
              : ["高さの指示", "採点対象外", "条件を満たした有声音なし"],
        ]
      : !clocked
        ? [
            error(run.end0, run.endall, "区間の長さ", "ms"),
            error(run.prefix0, run.prefixall, "共通部分の帯域", "dB"),
            error(run.union0, run.unionall, "長い方までの帯域", "dB"),
          ]
        : [["音素の代用", "採点対象外", "代用を含む区間"]];
  tips("tapeTips", t);
  $("tapeExplanation").textContent =
    (clocked
      ? "選択した音の誤差。基本形と選択した規則を比較。両方とも録音から推定した長さを使用。"
      : "数値は区間全体。🦍 は音ごとの基準時間、🎺 は長さも予測した。下の橙線は選んだ音の予測位置。") +
    " グラフは音高の指示と音量の指示。無声部にも指示があり、録音で高さを保留した部分は緑線が切れる。重なる線は手前の色が見える。";
  const intended = law.lengths[selection] * 10;
  const recorded = 10 * (focus.hi - focus.lo);
  const disag = take.estimates
    .slice(focus.lo, focus.hi)
    .filter(([a, b]) => a > 0 && b > 0 && Math.abs(12 * Math.log2(a / b)) > 0.75).length;
  $("tapeInfo").textContent =
    "録音の " +
    focus.symbol +
    " は " +
    recorded +
    " ms。🎺 は " +
    intended +
    " ms。二つの高さ推定が0.75半音を超えてずれたコマ " +
    disag +
    " 個。" +
    (v?.rise0 != null
      ? "録音の破裂候補は " +
        f(v.recorded_step_db, 2) +
        " dB上昇。音の先頭から " +
        v.recorded_peak_ms +
        " ms。"
      : "");
  $("tapeJson").textContent = JSON.stringify(
    {
      recorded_event: detail,
      rendered: v,
      estimated_hz_dio_neon: take.estimates.slice(focus.lo, focus.hi),
      accepted_hz: take.pitch.slice(focus.lo, focus.hi),
      measured_db: take.level.slice(focus.lo, focus.hi),
      instructed_hz: law.hz.slice(uplen, uplen + law.lengths[selection]),
      instructed_db: law.db.slice(uplen, uplen + law.lengths[selection]),
      run,
    },
    null,
    2,
  );
}
if (tapes.length) {
  $("tapes").hidden = $("toTapes").hidden = false;
  $("toTapes").onclick = () => $("tapes").scrollIntoView({ block: "start" });
  for (const entry of tapes) {
    const o = elem("option", f(entry.start / 100) + " 秒　" + entry.events.map((r) => r.symbol).join(" "));
    o.value = entry.group;
    $("tapeList").append(o);
  }
  $("tapeList").onchange = () =>
    chooseTake(
      tapes.find((t) => t.group === +$("tapeList").value),
      0,
    );
  $("tapeMode").onchange = () => chooseTake(take, selection);
  $("tapePrev").onclick = () => chooseTake(take, selection - 1);
  $("tapeNext").onclick = () => chooseTake(take, selection + 1);
  selectCanvas(
    "tapeGraph",
    (ratio) => {
      const n = ratio * tapeSpan();
      const i = take.events.findIndex((e) => e.hi > n);
      chooseTake(take, i < 0 ? take.events.length - 1 : i);
    },
    (i) => chooseTake(take, selection + i),
  );
  all("[data-tape]", (b) => run(() => tapeAudio(b)));
  const stops = report.rendered.fs01.events.filter((q) => q.rise0 != null);
  let initial;
  for (const v of stops) {
    const t = tapes.find((x) => x.group === v.group),
      j = t.events.findIndex((q) => q.at === v.at);
    const delta = v.rise1 - v.rise0;
    for (const field of delta > 1e-9 ? ["stopLosses", "allStops"] : ["allStops"]) {
      const b = elem(
        "button",
        f((t.start + t.events[j].lo) / 100) + " 秒　" + v.symbol + "　" + signed(delta, 2) + " dB",
        delta > 1e-9 ? "worse" : "better",
      );
      b.onclick = () => {
        chooseTake(t, j, "A");
        $("tapes").scrollIntoView({ block: "start" });
      };
      $(field).append(b);
    }
    if (!initial && delta > 1e-9) initial = [t, j];
  }
  if (!$("stopLosses").childElementCount)
    $("stopLosses").textContent = stops.length ? "この条件で増えた例なし" : "対象なし";
  take = initial ? initial[0] : tapes[0];
  selection = initial ? initial[1] : 0;
  $("tapeList").value = String(take.group);
}

function refresh() {
  if (active === "result") drawTape();
  if (active === "make") {
    drawScore();
    cursor(index);
  }
  if (active === "source") {
    drawReference();
    refCursor(refIndex);
  }
  if (active === "rules") {
    drawRules();
    drawOrder();
  }
}
all("[data-tab]", (b) => {
  silence();
  active = b.dataset.tab;
  many("[data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t === b)));
  many("article").forEach((t) => (t.hidden = t.id !== active));
  refresh();
});
window.addEventListener("resize", refresh);
$("reading").value = presets[0];
$("support").textContent = model.support.events + " 音を観測　" + Object.keys(A.targets).length + " 種類";
run(rules);
run(results);
run(ensure);
