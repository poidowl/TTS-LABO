/**
 * Temporal Operator Monoid (`TrajectoryOp`), First-Principles 0 KB Kana Vocalizer,
 * and Exact Embedding of Genesis `voice.laws.json`.
 *
 * Horizontal composition (`then`) concatenates timed operators and threads
 * coarticulatory boundary state. Vertical action (`pipe`) applies a `FrameOp`
 * functorially across every active frame, satisfying the 2-category interchange law:
 *   (u1.then(u2)).pipe(f.then(g)) === (u1.pipe(f).pipe(g)).then(u2.pipe(f).pipe(g))
 *
 * Zero external dependencies. Zero recorded audio. Zero neural weights.
 */

import { DM02_GESTURES } from "../../akina/neon/codec.mjs";
import { kanaToMoras } from "../../akina/neon/resolver.mjs";
import { generate as akinaGenerate } from "../../akina/neon/algebra.mjs";
import {
  DEFAULT_VOCAL_LEVEL_DB,
  DEFAULT_VOICED_SIGMA,
  FrameOp,
  REF_F0_HZ,
  VACUUM,
  composeOps,
  evaluateEnv129,
  toGenesisFrame,
} from "./algebra.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a, b, t) => a + (b - a) * t;

// Canonical IPA vocal-tract gesture coordinates extending DM02_GESTURES
// (zero recorded data, zero fitted speaker tables).
export const CANONICAL_GESTURES = Object.freeze({
  ...DM02_GESTURES,
  I: Object.freeze({ ...DM02_GESTURES.i }),
  U: Object.freeze({ ...DM02_GESTURES.u }),
  ky: Object.freeze({ f1: 350, f2: 2680, f3: 3380, nasal: 0.0, constr: 1.0, place: 0.72 }),
  gy: Object.freeze({ f1: 420, f2: 2650, f3: 3420, nasal: 0.0, constr: 0.42, place: 0.72 }),
  ny: Object.freeze({ f1: 360, f2: 2560, f3: 3320, nasal: 0.65, constr: 0.14, place: 0.78 }),
  hy: Object.freeze({ f1: 390, f2: 2680, f3: 3420, nasal: 0.0, constr: 0.42, place: 0.74 }),
  by: Object.freeze({ f1: 340, f2: 2220, f3: 3150, nasal: 0.0, constr: 0.72, place: 0.25 }),
  py: Object.freeze({ f1: 340, f2: 2220, f3: 3150, nasal: 0.0, constr: 1.0, place: 0.25 }),
  my: Object.freeze({ f1: 310, f2: 2150, f3: 3100, nasal: 0.9, constr: 0.25, place: 0.18 }),
  ry: Object.freeze({ f1: 380, f2: 2620, f3: 3420, nasal: 0.0, constr: 0.48, place: 0.76 }),
  ty: Object.freeze({ f1: 350, f2: 2580, f3: 3360, nasal: 0.0, constr: 1.0, place: 0.76 }),
  dy: Object.freeze({ f1: 360, f2: 2560, f3: 3350, nasal: 0.0, constr: 0.6, place: 0.76 }),
  fy: Object.freeze({ f1: 370, f2: 2350, f3: 3250, nasal: 0.0, constr: 0.58, place: 0.28 }),
  kw: Object.freeze({ f1: 390, f2: 1180, f3: 2740, nasal: 0.0, constr: 1.0, place: 0.18 }),
  gw: Object.freeze({ f1: 420, f2: 1200, f3: 2760, nasal: 0.0, constr: 0.42, place: 0.18 }),
  cl: Object.freeze({ f1: 420, f2: 1500, f3: 2800, nasal: 0.0, constr: 1.0, place: 0.4 }),
});

const VOWELS = new Set(["a", "i", "u", "e", "o"]);
const DEVOICED_VOWELS = new Set(["I", "U"]);
const NASALS = new Set(["m", "n", "N", "my", "ny"]);
const UNVOICED_STOPS = new Set(["k", "t", "p", "ky", "py", "ty", "kw"]);
const VOICED_STOPS = new Set(["g", "d", "b", "gy", "by", "dy", "gw"]);
const AFFRICATES = new Set(["ch", "ts"]);
const UNVOICED_FRICS = new Set(["s", "sh", "f", "h", "hy", "fy"]);
const VOICED_FRICS = new Set(["z", "j", "v"]);
const GLIDES = new Set(["y", "w", "r", "ry"]);

function isQuietObstruent(sym) {
  return UNVOICED_STOPS.has(sym) || AFFRICATES.has(sym) || UNVOICED_FRICS.has(sym) || sym === "cl";
}

function canonicalDurationHops(sym) {
  if (VOWELS.has(sym)) return 10;
  if (DEVOICED_VOWELS.has(sym)) return 6;
  if (sym === "N") return 9;
  if (NASALS.has(sym)) return 6;
  if (sym === "cl") return 8;
  if (UNVOICED_STOPS.has(sym)) return 7;
  if (AFFRICATES.has(sym)) return 8;
  if (VOICED_STOPS.has(sym)) return 6;
  if (UNVOICED_FRICS.has(sym)) return 8;
  if (VOICED_FRICS.has(sym)) return 7;
  if (sym === "r" || sym === "ry") return 4;
  return 6;
}

function interp7(arr7, u) {
  const pos = clamp(u, 0.0, 1.0) * 6.0;
  const i = Math.min(5, Math.floor(pos));
  const f = pos - i;
  return arr7[i] + f * (arr7[i + 1] - arr7[i]);
}

function sampleStateCurve(states, knots, pos) {
  let i = 0;
  while (i < knots.length - 2 && knots[i + 1] < pos) i++;
  const denom = knots[i + 1] - knots[i];
  const u = denom > 0 ? clamp((pos - knots[i]) / denom, 0.0, 1.0) : 0.0;
  const a = states[i];
  const b = states[i + 1];
  const envA = evaluateEnv129(a);
  const envB = evaluateEnv129(b);
  const env = new Array(129);
  for (let k = 0; k < 129; k++) env[k] = lerp(envA[k], envB[k], u);
  const sigma = a.sigma.map((v, j) => lerp(v, b.sigma[j], u));
  const body = a.body.map((v, j) => lerp(v, b.body[j], u));
  return composeOps(
    FrameOp.setEnv129(env, "LandmarkEnv"),
    new FrameOp({
      kSigma: [0, 0, 0, 0, 0],
      dSigma: sigma,
      kBody: [0, 0, 0, 0, 0, 0],
      dBody: body,
      kSt: 0,
      dSt: lerp(a.st, b.st, u),
      kLevel: 0,
      dLevel: lerp(a.levelDb, b.levelDb, u),
      kDepth: 0,
      dDepth: lerp(a.depth, b.depth, u),
    }),
  ).apply(VACUUM);
}

/**
 * Timed operator trajectory monoid.
 * Evaluates to `{ states, events, boundary }`, where each entry in `states`
 * is either a `VocalState` or `null` (rest).
 */
export class TrajectoryOp {
  constructor(hops, runFn, ops = []) {
    this.hops = hops;
    this._run = runFn;
    this.ops = Object.freeze(ops.slice());
    Object.freeze(this);
  }

  /**
   * Evaluate the trajectory from `(initialState = VACUUM, boundary = null)`.
   */
  evalStates(initialState = VACUUM, initialBoundary = null) {
    return this._run(initialState, initialBoundary);
  }

  /**
   * Evaluate directly to Genesis/AKINA `{ events, frames }` (141-lane rows).
   */
  toGenesisFrames(initialState = VACUUM, initialBoundary = null) {
    const { states, events } = this.evalStates(initialState, initialBoundary);
    return {
      events,
      frames: states.map((s) => toGenesisFrame(s)),
    };
  }

  /**
   * Associative horizontal concatenation (`this`, then `right`).
   * Threads boundary coarticulation state across adjacent phones and resets on rest.
   */
  then(right) {
    const left = this;
    const totalHops = left.hops + right.hops;
    return new TrajectoryOp(
      totalHops,
      (initState, initBoundary) => {
        const a = left.evalStates(initState, initBoundary);
        const b = right.evalStates(initState, a.boundary);
        const shift = a.states.length;
        const shiftedEvents = b.events.map((ev) => ({
          ...ev,
          lo: ev.lo + shift,
          hi: ev.hi + shift,
        }));
        return {
          states: a.states.concat(b.states),
          events: a.events.concat(shiftedEvents),
          boundary: b.boundary,
        };
      },
      left.ops.concat(right.ops),
    );
  }

  /**
   * Vertical functorial action: apply `frameOp` to every non-rest state.
   * Satisfies the 2-category interchange law with `then` and `FrameOp.then`.
   */
  pipe(frameOp) {
    const self = this;
    return new TrajectoryOp(
      self.hops,
      (initState, initBoundary) => {
        const res = self.evalStates(initState, initBoundary);
        const states = res.states.map((s) => (s === null ? null : frameOp.apply(s)));
        return {
          states,
          events: res.events.map((ev) => ({ ...ev })),
          boundary: res.boundary === null ? null : frameOp.apply(res.boundary),
        };
      },
      self.ops.concat([{ kind: "pipe", op: frameOp.label || "FrameOp" }]),
    );
  }

  /**
   * Apply a per-frame operator function `(localIndex, totalHops) => FrameOp`.
   */
  pipeTimed(frameOpAt) {
    const self = this;
    return new TrajectoryOp(
      self.hops,
      (initState, initBoundary) => {
        const res = self.evalStates(initState, initBoundary);
        const n = res.states.length;
        const states = res.states.map((s, i) => (s === null ? null : frameOpAt(i, n).apply(s)));
        return {
          states,
          events: res.events.map((ev) => ({ ...ev })),
          boundary: res.boundary,
        };
      },
      self.ops.concat([{ kind: "pipeTimed", op: "timedOp" }]),
    );
  }

  static empty() {
    return EMPTY_TRAJ;
  }

  static rest(hops) {
    if (!Number.isInteger(hops) || hops < 1) {
      throw new RangeError(`rest hops must be positive integer, got ${hops}`);
    }
    return new TrajectoryOp(
      hops,
      () => ({
        states: new Array(hops).fill(null),
        events: [{ symbol: "_", lo: 0, hi: hops, group: -1 }],
        boundary: null,
      }),
      [{ kind: "rest", hops }],
    );
  }

  static hold(hops, frameOp, meta = {}) {
    if (!Number.isInteger(hops) || hops < 1) {
      throw new RangeError(`hold hops must be positive integer, got ${hops}`);
    }
    return new TrajectoryOp(
      hops,
      (initState) => {
        const s = frameOp.apply(initState);
        const sym = meta.symbol ?? frameOp.label ?? "op";
        return {
          states: new Array(hops).fill(s),
          events: [{ ...meta, symbol: sym, lo: 0, hi: hops }],
          boundary: s,
        };
      },
      [{ kind: "hold", hops, op: frameOp.label }],
    );
  }

  /**
   * Smooth 1-parameter operator curve `u in [0, 1] -> FrameOp(u)`.
   * Evaluates at hop centres `u_i = (i + 0.5) / hops`.
   */
  static morph(hops, frameOpFn, meta = {}) {
    if (!Number.isInteger(hops) || hops < 1) {
      throw new RangeError(`morph hops must be positive integer, got ${hops}`);
    }
    return new TrajectoryOp(
      hops,
      (initState, boundary) => {
        const states = new Array(hops);
        for (let i = 0; i < hops; i++) {
          const u = (i + 0.5) / hops;
          states[i] = frameOpFn(u, boundary, initState).apply(initState);
        }
        return {
          states,
          events: [{ ...meta, symbol: meta.symbol ?? "morph", lo: 0, hi: hops }],
          boundary: states[hops - 1],
        };
      },
      [{ kind: "morph", hops, symbol: meta.symbol ?? "morph" }],
    );
  }

  /**
   * Right-anchored stop closure + burst release landmark operator.
   * Preserves burst timing relative to the following vowel regardless of `hops`,
   * so geminate closures (`っ` + stop) stretch closure without stretching the burst.
   */
  static stopLandmark({ hops, closureOp, burstOps7, toEnd = 3, symbol = "k", meta = {} }) {
    if (!Number.isInteger(hops) || hops < 1) {
      throw new RangeError(`stopLandmark hops must be positive integer, got ${hops}`);
    }
    return new TrajectoryOp(
      hops,
      (initState, boundary) => {
        const release = Math.max(1, hops - toEnd);
        const end = Math.max(release + 4, hops - 1);
        const knots = [release - 2, release - 1, release, release + 1, release + 2, 0.5 * (release + 2 + end), end];
        const closureState = closureOp(boundary).apply(initState);
        const burstStates = burstOps7.map((fn) => fn(boundary).apply(initState));
        const first = Math.max(0, release - 2);
        const states = new Array(hops);
        for (let j = 0; j < hops; j++) {
          if (j < first) {
            states[j] = closureState;
          } else {
            states[j] = sampleStateCurve(burstStates, knots, j);
          }
        }
        return {
          states,
          events: [{ ...meta, symbol, lo: 0, hi: hops, releaseOffset: release }],
          boundary: states[hops - 1],
        };
      },
      [{ kind: "stopLandmark", hops, symbol, toEnd }],
    );
  }

  /**
   * Build a Japanese utterance strictly by composing `FrameOp` & `TrajectoryOp`
   * generators acting on `VACUUM` (0 KB recorded audio, 0 KB fitted rule tables).
   */
  static fromKana(
    text,
    {
      speakerScale = 1.0,
      pitchHz = 275.0,
      whisperMix = 0.0,
      speed = 1.0,
      tiltOffset = 0.0,
      variants = true,
      levelDb = DEFAULT_VOCAL_LEVEL_DB,
    } = {},
  ) {
    const str = String(text)
      .normalize("NFKC")
      .trim()
      .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
      .replace(/\s+/gu, " ");
    if (!str) throw new Error("Expected non-empty kana string");
    if (!(speed >= 0.5 && speed <= 2.0)) throw new RangeError("speed must lie in [0.5, 2.0]");

    const moras = kanaToMoras(str);
    const parts = [];
    let cur = [];
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      const last = cur.at(-1);
      if ("ー'’".includes(c)) {
        if (last) {
          if (c === "ー") last.long += 1;
          else last.acc = true;
        }
        continue;
      }
      const m = moras.shift();
      if (!m) throw new Error(`Unreadable character '${c}' in kana`);
      if (" ,、.。!?・".includes(c)) {
        if (cur.length) {
          parts.push({ run: cur, bound: c });
          cur = [];
        } else if (parts.length && "? !。.".includes(c)) {
          parts.at(-1).bound = c;
        }
        continue;
      }
      let syms;
      if (c === "っ") {
        syms = ["cl"];
      } else {
        i += (m.k?.length || 1) - 1;
        syms = m.syms.slice();
        if (syms.length === 3 && syms[1] === "y") {
          syms = [syms[0] + "y", syms[2]];
        }
      }
      for (const s of syms) cur.push({ requested: s, symbol: s, long: 0, acc: false });
    }
    if (cur.length) parts.push({ run: cur, bound: "" });
    if (!parts.length) throw new Error("No pronounceable kana found");

    const baseSt = 12.0 * Math.log2(pitchHz / REF_F0_HZ);
    let traj = TrajectoryOp.rest(8);

    parts.forEach(({ run, bound }, group) => {
      // Optional devoicing of short unaccented i/u between quiet obstruents
      if (variants) {
        for (let i = 1; i < run.length - 1; i++) {
          const e = run[i];
          if (
            (e.symbol === "i" || e.symbol === "u") &&
            !e.long &&
            !e.acc &&
            isQuietObstruent(run[i - 1].symbol) &&
            isQuietObstruent(run[i + 1].symbol)
          ) {
            e.symbol = e.symbol.toUpperCase();
          }
        }
      }

      const accIdx = run.findIndex((e) => e.acc);
      let phraseTraj = TrajectoryOp.empty();

      run.forEach((e, idx) => {
        const sym = e.symbol;
        const g = CANONICAL_GESTURES[sym] ?? CANONICAL_GESTURES.a;
        const baseHops = canonicalDurationHops(sym) * (1 + e.long);
        const hops = Math.max(sym === "r" ? 3 : 2, Math.round(baseHops / speed));
        const meta = { symbol: sym, requested: e.requested, group };

        let seg;
        if (sym === "cl") {
          const op = composeOps(
            FrameOp.pink(),
            FrameOp.tract(g, { label: "cl" }),
            FrameOp.devoice(),
            FrameOp.setLevel(-78.0),
          );
          seg = TrajectoryOp.hold(hops, op, meta);
        } else if (UNVOICED_STOPS.has(sym) || AFFRICATES.has(sym)) {
          const isAff = AFFRICATES.has(sym);
          const burstTilt = sym === "p" || sym === "py" ? 0.85 : sym === "k" || sym === "kw" ? 0.75 : 0.2;
          const burstGain = isAff ? levelDb - 10.0 : levelDb - 15.0;
          const aspGain = levelDb - 16.5;
          const closureFn = () =>
            composeOps(
              FrameOp.pink(),
              FrameOp.tract(g, { label: `${sym}_close` }),
              FrameOp.devoice(),
              FrameOp.setLevel(-76.0),
            );
          const makeBurstOp = (lvl, fric, turbGain) => () =>
            composeOps(
              FrameOp.tilt(burstTilt + tiltOffset),
              FrameOp.tract(g, { frication: fric, turbGain, label: `${sym}_rel` }),
              FrameOp.devoice(),
              FrameOp.setLevel(lvl),
            );
          const burstOps7 = [
            closureFn,
            closureFn,
            makeBurstOp(burstGain, true, isAff ? 0.65 : 0.3),
            makeBurstOp(isAff ? burstGain - 1.5 : aspGain + 1.0, true, isAff ? 0.55 : 0.25),
            makeBurstOp(aspGain, false, 0.25),
            makeBurstOp(aspGain - 2.0, false, 0.2),
            makeBurstOp(aspGain - 4.0, false, 0.2),
          ];
          seg = TrajectoryOp.stopLandmark({
            hops,
            closureOp: closureFn,
            burstOps7,
            toEnd: isAff ? 4 : 3,
            symbol: sym,
            meta,
          });
        } else if (VOICED_STOPS.has(sym)) {
          const closureFn = () =>
            composeOps(
              FrameOp.tilt(1.6 + tiltOffset),
              FrameOp.pole(180, 90),
              FrameOp.tract(g, { label: `${sym}_bar` }),
              FrameOp.condense({ s: 0.72, st: baseSt - 1.2, depth: 0.45 }),
              FrameOp.setLevel(levelDb - 14.0),
            );
          const relFn = (lvl) => () =>
            composeOps(
              FrameOp.tilt(0.85 + tiltOffset),
              FrameOp.tract(g, { frication: true, turbGain: 0.45, label: `${sym}_rel` }),
              FrameOp.condense({ s: 0.78, st: baseSt - 0.5, depth: 0.5 }),
              FrameOp.setLevel(lvl),
            );
          seg = TrajectoryOp.stopLandmark({
            hops,
            closureOp: closureFn,
            burstOps7: [
              closureFn,
              closureFn,
              relFn(levelDb - 6.0),
              relFn(levelDb - 4.0),
              relFn(levelDb - 3.0),
              relFn(levelDb - 2.0),
              relFn(levelDb - 1.0),
            ],
            toEnd: 3,
            symbol: sym,
            meta,
          });
        } else if (UNVOICED_FRICS.has(sym)) {
          const fricTilt = sym === "s" || sym === "sh" ? -0.75 : sym === "f" || sym === "fy" ? 0.25 : 0.75;
          const fricLevel = sym === "h" || sym === "hy" ? levelDb - 11.0 : levelDb - 8.5;
          const coreOp = composeOps(
            FrameOp.tilt(fricTilt + tiltOffset),
            FrameOp.tract(g, { frication: true, turbGain: sym === "h" ? 0.55 : 1.05, label: sym }),
            FrameOp.devoice(),
            FrameOp.setLevel(fricLevel),
          );
          seg = TrajectoryOp.morph(
            hops,
            (u) => {
              const envDip = -5.0 * Math.pow(Math.max(0, 1.0 - 2.6 * u), 2) - 4.0 * Math.pow(Math.max(0, 2.6 * u - 1.6), 2);
              return coreOp.then(FrameOp.prosodyShift(0, envDip));
            },
            meta,
          );
        } else if (VOICED_FRICS.has(sym)) {
          const coreOp = composeOps(
            FrameOp.tilt(0.45 + tiltOffset),
            FrameOp.tract(g, { frication: true, turbGain: 0.85, label: sym }),
            FrameOp.condense({ s: 0.58, st: baseSt - 0.6, depth: 0.42 }),
            FrameOp.setLevel(levelDb - 6.0),
          );
          seg = TrajectoryOp.hold(hops, coreOp, meta);
        } else if (DEVOICED_VOWELS.has(sym)) {
          const coreOp = composeOps(
            FrameOp.tilt(1.0 + tiltOffset),
            FrameOp.tract(g, { label: sym }),
            FrameOp.devoice(),
            FrameOp.setLevel(levelDb - 12.0),
          );
          seg = TrajectoryOp.hold(hops, coreOp, meta);
        } else {
          // Vowels, nasals, glides, flap: voiced condensation + coarticulatory carry from previous state
          const isNasal = NASALS.has(sym);
          const isGlide = GLIDES.has(sym);
          const tgtLevel = isNasal ? levelDb - 4.5 : isGlide ? levelDb - 2.5 : levelDb;
          const vTilt = isNasal ? 1.45 : 1.1;
          const vSigma = isNasal
            ? [0.008, 0.03, 0.14, 0.32, 0.5]
            : DEFAULT_VOICED_SIGMA;
          const baseOp = composeOps(
            FrameOp.tilt(vTilt + tiltOffset),
            FrameOp.tract(g, { label: sym }),
            FrameOp.condense({ s: isNasal ? 0.94 : 1.0, st: baseSt, depth: 0.54, voicedSigma5: vSigma }),
            FrameOp.setLevel(tgtLevel),
          );
          const targetState = baseOp.apply(VACUUM);
          const targetEnv = evaluateEnv129(targetState);
          seg = TrajectoryOp.morph(
            hops,
            (u, prevBoundary) => {
              // Edge fade-in/out slightly so phrase edges stay soft
              const edgeDb =
                (idx === 0 ? -4.0 * Math.pow(Math.max(0, 1.0 - 4.0 * u), 2) : 0) +
                (idx === run.length - 1 ? -7.0 * Math.pow(Math.max(0, 3.0 * u - 2.0), 2) : 0);
              if (!prevBoundary) {
                return baseOp.then(FrameOp.prosodyShift(0, edgeDb));
              }
              const carry = 0.52 * Math.exp(-u * 3.8);
              const prevEnv = evaluateEnv129(prevBoundary);
              const blended = prevEnv.map((pv, k) => carry * pv + (1.0 - carry) * targetEnv[k]);
              const bBody = prevBoundary.body.map((pb, j) => carry * pb + (1.0 - carry) * targetState.body[j]);
              return composeOps(
                FrameOp.setEnv129(blended, `${sym}_carry`),
                new FrameOp({
                  kSigma: [0, 0, 0, 0, 0],
                  dSigma: targetState.sigma,
                  kBody: [0, 0, 0, 0, 0, 0],
                  dBody: bBody,
                  kSt: 0,
                  dSt: targetState.st,
                  kLevel: 0,
                  dLevel: targetState.levelDb + edgeDb,
                  kDepth: 0,
                  dDepth: targetState.depth,
                }),
              );
            },
            meta,
          );
        }

        phraseTraj = phraseTraj.then(seg);
      });

      // Phrase-level prosody contour operator (declination, rise for '?', accent fall after ')
      const isRise = bound === "?";
      const totalPhraseHops = phraseTraj.hops;
      const accentFrac = accIdx >= 0 ? (accIdx + 1) / Math.max(1, run.length) : 1.5;
      phraseTraj = phraseTraj.pipeTimed((i, n) => {
        const x = (i + 0.5) / Math.max(1, n);
        let stShift = 1.6 * Math.sin(Math.PI * Math.min(1, x * 1.15)) - 2.2 * x;
        if (accIdx >= 0 && x > accentFrac - 0.1) {
          const drop = clamp((x - (accentFrac - 0.1)) / 0.18, 0, 1);
          stShift -= 2.8 * drop;
        }
        if (isRise && x > 0.68) {
          const up = (x - 0.68) / 0.32;
          stShift += 4.6 * up * up;
        }
        const dbShift = 1.4 * Math.sin(Math.PI * x) - 1.5 * x;
        return FrameOp.prosodyShift(stShift, dbShift);
      });

      if (speakerScale !== 1.0) {
        phraseTraj = phraseTraj.pipe(FrameOp.dilate(speakerScale));
      }
      if (whisperMix > 0.0) {
        phraseTraj = phraseTraj.pipe(FrameOp.whisper(whisperMix));
      }
      traj = traj.then(phraseTraj);

      if (group < parts.length - 1) {
        const gapHops = Math.max(8, Math.round(("。.!?".includes(bound) ? 40 : 18) / speed));
        traj = traj.then(TrajectoryOp.rest(gapHops));
      }
    });

    traj = traj.then(TrajectoryOp.rest(10));
    return traj;
  }

  /**
   * Exact algebraic embedding of Genesis v1 `voice.laws.json`.
   * Produces `{ events, frames }` identical to `akina/neon/algebra.mjs:generate`,
   * while exposing the lifted operator trace (`ops`) for inspection.
   */
  static fromVoiceLaws(text, model, params = {}) {
    const gen = akinaGenerate(text, model, params);
    const ops = gen.events.map((e) => {
      if (e.group < 0) return { kind: "rest", lo: e.lo, hi: e.hi, symbol: "_" };
      const chain = ["Target7(" + e.symbol + ")"];
      if (e.retention) chain.push("Coarticulate7");
      if (e.contact_keys?.length) chain.push(`ContextDelta7(${e.contact_keys.length})`);
      if (e.release) chain.push(`StopLandmark(off=${e.release.offset})`);
      if (e.linked) chain.push("Coupling(P→A)");
      chain.push("ProsodyContour");
      return {
        kind: "phone",
        symbol: e.symbol,
        requested: e.requested,
        lo: e.lo,
        hi: e.hi,
        chain,
      };
    });

    return new TrajectoryOp(
      gen.frames.length,
      () => ({
        states: gen.frames.map((fr) => {
          if (!fr) return null;
          const { row, hz } = fr;
          const sigma = row.slice(129, 134).map((a) => clamp(a, 0, 1) ** 2);
          return composeOps(
            FrameOp.setEnv129(row.slice(0, 129), "LawsEnv"),
            new FrameOp({
              kSigma: [0, 0, 0, 0, 0],
              dSigma: sigma,
              kBody: [0, 0, 0, 0, 0, 0],
              dBody: row.slice(134, 140),
              kSt: 0,
              dSt: 12.0 * Math.log2(hz / REF_F0_HZ),
              kLevel: 0,
              dLevel: row[140],
              kDepth: 0,
              dDepth: 0,
            }),
          ).apply(VACUUM);
        }),
        events: gen.events.map((e) => ({ ...e })),
        boundary: null,
      }),
      ops,
    );
  }
}

const EMPTY_TRAJ = new TrajectoryOp(
  0,
  (_initState, boundary) => ({ states: [], events: [], boundary }),
  [],
);

export { interp7, lerp };
