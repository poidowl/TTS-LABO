import fs from "node:fs";
import { HEADER } from "./neon/score.mjs";
import { DM02_MAGIC } from "./neon/codec.mjs";
import {
  parseFs01Bytes,
  buildFs01Bytes,
  FS01_RES_EDGES as E,
  packFs01Level,
  unpackFs01Level,
} from "../../neon/fs01/fs01_codec.mjs";
import { decodeFs01Sparkless } from "../../neon/fs01/sparkless.mjs";
import assert from "node:assert/strict";
const mix = (a, b, t) => a.map((v, j) => v + t * (b[j] - v));
const norm = (a) => Math.hypot(...a);
// Reduce the 10 tones and 12 residual bands to 12 energy envelopes.
// Greedy interpolation knots use relative vector error with a quiet floor.
function extract(input, tolerance = 0.18) {
  const { rows, sampleCount } = parseFs01Bytes(input);
  assert(
    Number.isFinite(tolerance) &&
      tolerance >= 0 &&
      rows.length >= 2 &&
      rows.length <= 12000,
  );
  const a = rows.map((r) => {
    const p = Array.from(r.resLevels, (v) => v * v);
    for (const x of r.atoms) {
      const j = E.findIndex((e) => e > x.freqHz) - 1;
      if (j >= 0) p[j] += (x.mag * x.mag) / 2;
    }
    return p.map(Math.sqrt);
  });
  const ids = new Set([0, a.length - 1]);
  const pending = [[0, a.length - 1]];
  while (pending.length) {
    const [l, r] = pending.pop();
    let best = tolerance,
      k;
    for (let i = l + 1; i < r; i++) {
      const ref = mix(a[l], a[r], (i - l) / (r - l));
      const err = norm(ref.map((v, j) => v - a[i][j])) / (0.008 + norm(a[i]));
      if (err > best) {
        best = err;
        k = i;
      }
    }
    if (k) {
      ids.add(k);
      pending.push([l, k], [k, r]);
    }
  }

  return (
    [
      "AKINA 0.1",
      "LENGTH " + sampleCount,
      ...[...ids]
        .sort((x, y) => x - y)
        .map((i) =>
          [
            i === 0 ? "OPEN" : i === a.length - 1 ? "CLOSE" : "TURN",
            i,
            ...a[i].map(packFs01Level),
          ].join(" "),
        ),
      "BIND 0 0",
      "PLAY 0 " + a.length + " 1",
    ].join("\n") + "\n"
  );
}
// Match equal fractions of spectral power in ascending frequency order.
// At intermediate progress, move each fraction along the band axis.
function travel(u, v, t) {
  const a = norm(u),
    b = norm(v);
  if (!a || !b) return mix(u, v, t);
  const x = u.map((w) => (w / a) ** 2),
    y = v.map((w) => (w / b) ** 2);
  const power = Array(12).fill(0);
  let i = 0,
    j = 0;
  while (i < 12 && j < 12) {
    const m = Math.min(x[i], y[j]),
      pos = i + (j - i) * t,
      k = Math.floor(pos);
    power[k] += m * (1 - (pos - k));
    if (k < 11) power[k + 1] += m * (pos - k);
    x[i] -= m;
    y[j] -= m;
    if (x[i] <= 0) i++;
    if (y[j] <= 0) j++;
  }
  return power.map((w) => Math.sqrt(w) * (a + (b - a) * t));
}
function tone({ raw, phase, hz, amount }) {
  const v = raw.slice();
  const atoms = [];
  if (amount) {
    // Move a fraction of each low band's power into one harmonic.
    const used = new Set();
    for (let h = 1; h <= 10; h++) {
      const f = hz * h,
        j = E.findIndex((e) => e > f) - 1;
      if (j < 0 || used.has(j) || f > 3100) continue;
      used.add(j);
      const share =
        amount * Math.min(1, (norm(v.slice(0, 6)) / (norm(v) + 1e-8)) * 2);
      atoms.push({
        freqHz: f,
        mag: v[j] * Math.sqrt(2 * share),
        phaseRad: (phase + Math.PI * hz * 0.01) * h + 0.31 * h * h,
      });
      v[j] *= Math.sqrt(1 - share);
    }
  }
  return { atoms, resLevels: v };
}
// Steer only the outgoing shape. Keep the incoming rows and the
// pre-quantization envelope norm unchanged, including exact silence.
function anticipate(rows, split, n, [lead, strength, shift]) {
  if (!strength) return;
  const dest = Array(12).fill(0);
  for (let k = 0; k < Math.min(n, 3); k++) {
    rows[split + k].raw.forEach((x, j) => {
      dest[j] += x * x;
    });
  }
  const target = dest.map(Math.sqrt),
    mag = norm(target);
  if (!mag) return;
  const unit = target.map((x) => x / mag);
  for (let k = 0; k < lead; k++) {
    const row = rows[split - lead + k],
      a = row.raw,
      energy = norm(a);
    if (!energy) continue;
    const t = (k + 1) / lead,
      weight = strength * t * t * (3 - 2 * t);
    const d = unit.map((x, j) => x - a[j] / energy);
    const v = a.map((x, j) => {
      const pos = j - shift,
        l = Math.floor(pos),
        f = pos - l;
      return Math.max(
        0,
        x + energy * weight * ((d[l] ?? 0) * (1 - f) + (d[l + 1] ?? 0) * f),
      );
    });
    const m = norm(v);
    if (m) row.raw = v.map((x) => (x * energy) / m);
  }
}
function compile(text) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split("#")[0].trim())
    .filter(Boolean);
  const version = lines.shift();
  assert(["AKINA 0.1", "AKINA 0.2", "AKINA 0.3"].includes(version));
  let aim = null,
    link = 0,
    previous = 0;
  const curve = [],
    rows = [];
  let length,
    hz = 0,
    amount = 0,
    phase = 0,
    closed = false,
    last = -1,
    tail = 0;
  for (const line of lines) {
    const [op, ...tokens] = line.split(/\s+/),
      args = tokens.map(Number);
    assert(args.every(Number.isFinite), line);
    const [a, b, c] = args;
    if (op === "LENGTH") {
      assert(
        !length &&
          args.length === 1 &&
          Number.isInteger(a) &&
          a > 0 &&
          a <= 48000 * 120,
      );
      length = a;
      continue;
    }
    if (["OPEN", "TURN", "CLOSE"].includes(op)) {
      assert(
        !closed &&
          Number.isInteger(a) &&
          a > last &&
          a < Math.ceil(length / 480) &&
          args.length === 13,
        line,
      );
      assert(last < 0 ? op === "OPEN" && a === 0 : op !== "OPEN");
      const v = args.slice(1).map((q) => {
        assert(Number.isInteger(q) && q >= 0 && q <= 255);
        return unpackFs01Level(q);
      });
      if (last >= 0)
        for (let i = last + 1; i < a; i++)
          curve[i] = mix(curve[last], v, (i - last) / (a - last));
      curve[a] = v;
      last = a;
      closed = op === "CLOSE";
      if (closed) assert(a === Math.ceil(length / 480) - 1);
      continue;
    }
    assert(closed, line);
    if (link || aim) assert(op === "PLAY", line);
    if (op === "AIM" && version === "AKINA 0.3") {
      assert(
        args.length === 3 &&
          Number.isInteger(a) &&
          a >= 1 &&
          a <= previous &&
          b >= 0 &&
          b <= 1 &&
          Math.abs(c) <= 2,
        line,
      );
      aim = args;
      continue;
    }
    if (op === "LINK" && version !== "AKINA 0.1") {
      assert(
        !link &&
          args.length === 1 &&
          Number.isInteger(a) &&
          a >= 1 &&
          a < previous &&
          !amount,
        line,
      );
      link = a;
      continue;
    }

    if (op === "BIND") {
      previous = 0;
      assert(
        args.length === 2 &&
          b >= 0 &&
          b <= 1 &&
          ((a === 0 && b === 0) || (a >= 100 && a <= 380)),
      );
      hz = a;
      amount = b;
      continue;
    }
    if (op === "REST") {
      previous = 0;
      assert(Number.isInteger(a) && a > 0 && rows.length + a <= 12000);
      for (let i = 0; i < a; i++)
        rows.push({ raw: Array(12).fill(0), amount: 0 });
      tail = 0;
      continue;
    }
    assert(
      op === "PLAY" &&
        args.length === 3 &&
        Number.isInteger(a) &&
        Number.isInteger(b) &&
        a >= 0 &&
        b <= curve.length &&
        a < b &&
        c >= 0.25 &&
        c <= 4,
      line,
    );
    const n = Math.max(1, Math.round((b - a) * c));
    assert(rows.length + n <= 12000);
    for (let i = 0; i < n; i++) {
      const x = a + ((b - a - 1) * i) / Math.max(1, n - 1),
        l = Math.floor(x);
      const v = mix(curve[l], curve[Math.min(b - 1, l + 1)], x - l);
      rows.push({ raw: v, phase, hz, amount });
      phase = (phase + 2 * Math.PI * hz * 0.01) % (2 * Math.PI);
    }
    if (aim) {
      anticipate(rows, rows.length - n, n, aim);
      aim = null;
    }
    if (link) {
      assert(link < n, line);
      const split = rows.length - n,
        left = split - link - 1,
        right = split + link;
      const u = rows[left].raw,
        v = rows[right].raw;
      for (let p = left + 1; p < right; p++) {
        const t = (p - left) / (right - left);
        rows[p].raw = travel(u, v, t * t * (3 - 2 * t));
      }
    }
    previous = n - link;
    link = 0;
    tail = b === curve.length && c === 1 ? curve.length * 480 - length : 0;
  }
  assert(rows.length && closed && !link && !aim);
  return buildFs01Bytes(rows.map(tone), rows.length * 480 - tail);
}
function wav(bytes) {
  const v = decodeFs01Sparkless(bytes),
    buf = Buffer.alloc(44 + 2 * v.length);
  buf.write("RIFF");
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WAVEfmt ", 8);
  for (const [p, x] of [
    [16, 16],
    [24, 48000],
    [28, 96000],
    [40, 2 * v.length],
  ])
    buf.writeUInt32LE(x, p);
  for (const [p, x] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    buf.writeUInt16LE(x, p);
  buf.write("data", 36);
  let peak = 1;
  for (const x of v) {
    assert(Number.isFinite(x));
    peak = Math.max(peak, Math.abs(x));
  }
  v.forEach((x, i) =>
    buf.writeInt16LE(Math.round((x * 32767) / peak), 44 + 2 * i),
  );
  return buf;
}
if (process.argv[2] === "kokoro") {
  const { execute } = await import("../genesis/kokoro/run.mjs");
  console.log(JSON.stringify(execute(process.argv.slice(3))));
} else if (process.argv[2] === "genesis") {
  const { run } = await import("../genesis/algebra/say.mjs");
  console.log(JSON.stringify(run(process.argv.slice(3))));
} else if (process.argv[2] === "neon") {
  const { run } = await import("./neon/run.mjs");
  const report = run(process.argv.slice(3));
  if (report) console.log(JSON.stringify(report));
} else {
  const [cmd, input, output, tol] = process.argv.slice(2);
  assert(
    input && output,
    "usage: node akina.mjs extract|compile|render input output [tolerance]",
  );
  const data = fs.readFileSync(input);
  assert(["extract", "compile", "render"].includes(cmd));
  const dm = cmd === "compile"
    ? data.toString("utf8").split(/\r?\n/).map(line => line.split("#")[0].trim()).find(Boolean) === HEADER
    : data.toString("ascii", 0, 4) === DM02_MAGIC;
  if (dm) {
    const { run } = await import("./neon/run.mjs");
    const report = run(process.argv.slice(2), data);
    if (report) console.log(JSON.stringify(report));
  } else {
    fs.writeFileSync(
      output,
      cmd === "extract"
        ? extract(data, tol === undefined ? undefined : Number(tol))
        : cmd === "compile"
          ? compile(data.toString())
          : wav(data),
      { flag: "wx" },
    );
  }
}
