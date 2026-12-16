import fs from "node:fs";
import {
  parseFs01Bytes,
  buildFs01Bytes,
  FS01_RES_EDGES as E,
  packFs01Level,
  unpackFs01Level,
} from "../neon/fs01/fs01_codec.mjs";
import { decodeFs01Sparkless } from "../neon/real_dsp/akina_real_dsp.mjs";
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
function compile(text) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split("#")[0].trim())
    .filter(Boolean);
  assert.equal(lines.shift(), "AKINA 0.1");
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
    if (op === "BIND") {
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
      assert(Number.isInteger(a) && a > 0 && rows.length + a <= 12000);
      for (let i = 0; i < a; i++)
        rows.push({ atoms: [], resLevels: Array(12).fill(0) });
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
      rows.push({ atoms, resLevels: v });
      phase = (phase + 2 * Math.PI * hz * 0.01) % (2 * Math.PI);
    }
    tail = b === curve.length && c === 1 ? curve.length * 480 - length : 0;
  }
  assert(rows.length && closed);
  return buildFs01Bytes(rows, rows.length * 480 - tail);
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
const [cmd, input, output, tol] = process.argv.slice(2);
assert(
  input && output,
  "usage: node akina.mjs extract|compile|render input output [tolerance]",
);
const data = fs.readFileSync(input);
assert(["extract", "compile", "render"].includes(cmd));
fs.writeFileSync(
  output,
  cmd === "extract"
    ? extract(data, tol === undefined ? undefined : Number(tol))
    : cmd === "compile"
      ? compile(data.toString())
      : wav(data),
  { flag: "wx" },
);
