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
