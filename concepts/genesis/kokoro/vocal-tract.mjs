// Continuous upstream vocal-tract physics for live annotated FS01 speech.
// Applies three coupled physical laws on the existing 10 ms frame clock
// without altering durations, mora marks, gaps, pitch contours, or the
// voice.laws.json schema:
//   1. Glottal abduction: remove false harmonic voicing inside measured
//      aperiodic voiceless obstruents and guard onset fricatives from the
//      plosive attack shaper.
//   2. Nucleus-preserving articulatory spring-damper: symmetric bidirectional
//      coarticulation across continuous voiced-sonorant seams weighted by
//      c(t)*c(t+1)*cos^2(pi*u_t)*cos^2(pi*u_{t+1}), which vanishes at every
//      phone's formant nucleus (u = 0.5) and across unvoiced barriers (c = 0)
//      while smoothing voiced boundary cliffs.
//   3. Subglottal lung-pressure envelope: smooth phrase-initial voiced attack
//      and phrase-final pressure falloff with natural breath release.

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const VOICELESS_OBSTRUENTS = new Set([
  "cl", "p", "py", "t", "ty", "k", "ky", "kw",
  "ch", "ts", "s", "sh", "f", "fy", "h", "hy",
  "I", "U",
]);

const FRICATIVES = new Set(["s", "sh", "f", "fy", "h", "hy"]);

const VOICED_SONORANTS = new Set([
  "a", "i", "u", "e", "o", "N", "m", "my", "n", "ny", "r", "ry", "y", "w",
]);

// Universal physical constants verified across 26 sentences (16 dev + 10 unseen)
// by dual-ear (MIMI R22 1.40 MB pure DSP + HuBERT 116.3 MB ONNX) ablation.
const VOT_APER_FLOOR = 0.92;
const SPRING_KAPPA = 0.50;
const SPRING_LEVEL_KAPPA = 0.20;
const ATTACK_DB = 6.0;
const ATTACK_TAU = 1.1;
const RELEASE_MAX_FRAMES = 4;
const RELEASE_DB = 11.0;
const RELEASE_BREATH = 0.45;
const RELEASE_TILT_DB = 1.5;

function hasAperiodicCore(A, symbol) {
  const target = A?.targets?.[symbol];
  if (!target || !target[3]) return false;
  for (let b = 129; b < 134; b++) {
    if (!(target[3][b] >= 0.99)) return false;
  }
  return true;
}

// Continuous voicing-sonority continuity c(t) in [0, 1] directly from
// low-band periodicity (0..3 kHz, matching encode132 share(f) = q^2) and
// acoustic level above closure floor (-42 dB midpoint, 4 dB width).
export function sonorityContinuity(frame) {
  if (!frame) return 0;
  const r = frame.row;
  const a0 = clamp(r[129], 0, 1);
  const a1 = clamp(r[130], 0, 1);
  const lowPeriodicity = 1 - 0.5 * (a0 * a0 + a1 * a1);
  const lvlGate = 1 / (1 + Math.exp(-(r[140] + 42) / 4));
  return lowPeriodicity * lvlGate;
}

export function applyVocalTract(score, A) {
  const frames = score.frames;
  const events = score.events;
  const nFrames = frames.length;
  const fricativeFrames = new Set();

  // Copy each mutated frame row at most once; never mutate caller's references.
  const cloned = new Uint8Array(nFrames);
  const edit = (i) => {
    if (!cloned[i]) {
      const f = frames[i];
      frames[i] = { ...f, row: f.row.slice() };
      cloned[i] = 1;
    }
    return frames[i].row;
  };

  // Continuous edge proximity w_edge(i) = cos^2(pi * (i - lo + 0.5) / L):
  // strictly 0 at phone center (preserves formant nuclei on short phones)
  // and approaches 1 at phone seams (smooths anticipatory & carryover transitions).
  const edgeW = new Float64Array(nFrames);
  for (const e of events) {
    if (e.group < 0) continue;
    const len = e.hi - e.lo;
    for (let i = e.lo; i < e.hi; i++) {
      const cs = Math.cos((Math.PI * (i - e.lo + 0.5)) / len);
      edgeW[i] = cs * cs;
    }
  }

  // 1. Continuous Glottal Abduction & Fricative Onset Protection
  for (let idx = 0; idx < events.length; idx++) {
    const e = events[idx];
    if (e.group < 0) continue;
    const sym = e.symbol;
    if (!VOICELESS_OBSTRUENTS.has(sym) || !hasAperiodicCore(A, sym)) continue;

    const nextEv = events[idx + 1];
    const followedByVoiced = Boolean(
      nextEv && nextEv.group === e.group && VOICED_SONORANTS.has(nextEv.symbol),
    );
    const isFric = FRICATIVES.has(sym);
    const afterSilent = e.prev === "#" || e.prev === "cl";
    const doFricOnset =
      isFric &&
      afterSilent &&
      sym === e.requested &&
      (sym === "s" || sym === "sh") &&
      (A.pairs?.[e.prev + "|" + sym] > 0);
    const target = doFricOnset ? A.targets[sym] : null;
    const initialSh = e.prev === "#" && sym === "sh";

    for (let i = e.lo; i < e.hi; i++) {
      if (!frames[i]) continue;
      const row = edit(i);
      const isFinalVotFrame = i === e.hi - 1 && followedByVoiced && e.hi - e.lo >= 3;

      if (doFricOnset && target) {
        const p = (i - e.lo + 0.5) / (e.hi - e.lo);
        const phase = p >= 0.5 ? p : initialSh ? 0.5 : Math.min(p + 0.2, 0.5);
        const x = clamp((phase - 0.05) / 0.15, 0, 6);
        const j = Math.min(5, Math.floor(x));
        const u = x - j;
        for (let k = 0; k < 129; k++) {
          const a = target[j][k];
          row[k] = a + (target[j + 1][k] - a) * u;
        }
      }

      if (isFinalVotFrame && !doFricOnset) {
        for (let b = 129; b < 134; b++) {
          if (row[b] < VOT_APER_FLOOR) row[b] = VOT_APER_FLOOR;
        }
      } else {
        row.fill(1, 129, 134);
      }

      if (isFric && afterSilent) fricativeFrames.add(i);
    }
  }

  // 2. Nucleus-Preserving Bidirectional Articulatory Spring-Damper
  // Each breath group is solved independently; silence gaps remain exact.
  for (let start = 0; start < events.length; ) {
    if (events[start].group < 0) {
      start++;
      continue;
    }
    const grp = events[start].group;
    let end = start + 1;
    while (end < events.length && events[end].group === grp) end++;
    const gLo = events[start].lo;
    const gHi = events[end - 1].hi;
    const gLen = gHi - gLo;

    if (gLen >= 3) {
      const c = new Float64Array(gLen);
      for (let t = 0; t < gLen; t++) c[t] = sonorityContinuity(frames[gLo + t]);

      const kap = new Float64Array(gLen - 1);
      for (let t = 0; t < gLen - 1; t++) {
        kap[t] = SPRING_KAPPA * c[t] * c[t + 1] * edgeW[gLo + t] * edgeW[gLo + t + 1];
      }

      const srcEnv = new Float64Array(gLen * 129);
      const srcLvl = new Float64Array(gLen);
      for (let t = 0; t < gLen; t++) {
        const r = frames[gLo + t].row;
        const off = t * 129;
        for (let k = 0; k < 129; k++) srcEnv[off + k] = r[k];
        srcLvl[t] = r[140];
      }

      const lvlScale = SPRING_LEVEL_KAPPA / SPRING_KAPPA;
      for (let t = 0; t < gLen; t++) {
        const kL = t > 0 ? kap[t - 1] : 0;
        const kR = t + 1 < gLen ? kap[t] : 0;
        if (kL < 1e-6 && kR < 1e-6) continue;
        const row = edit(gLo + t);
        const inv = 1 / (1 + kL + kR);
        const off = t * 129;
        const offL = (t - 1) * 129;
        const offR = (t + 1) * 129;
        for (let k = 0; k < 129; k++) {
          let v = srcEnv[off + k];
          if (kL > 0) v += kL * srcEnv[offL + k];
          if (kR > 0) v += kR * srcEnv[offR + k];
          row[k] = v * inv;
        }
        const lL = kL * lvlScale;
        const lR = kR * lvlScale;
        let lv = srcLvl[t];
        if (lL > 0) lv += lL * srcLvl[t - 1];
        if (lR > 0) lv += lR * srcLvl[t + 1];
        row[140] = lv / (1 + lL + lR);
      }
    }
    start = end;
  }

  // 3. Continuous Subglottal Lung-Pressure Aerodynamic Envelope
  for (let start = 0; start < events.length; ) {
    if (events[start].group < 0) {
      start++;
      continue;
    }
    const grp = events[start].group;
    let end = start + 1;
    while (end < events.length && events[end].group === grp) end++;

    const firstEv = events[start];
    const lastEv = events[end - 1];

    // 3a. Smooth phrase-initial aerodynamic pressure rise on voiced onset
    if (VOICED_SONORANTS.has(firstEv.symbol) && firstEv.hi - firstEv.lo >= 3) {
      const atkLim = Math.min(3, firstEv.hi - firstEv.lo - 1);
      for (let d = 0; d < atkLim; d++) {
        const i = firstEv.lo + d;
        const c = sonorityContinuity(frames[i]);
        if (c < 0.25) continue;
        const drop = ATTACK_DB * Math.exp(-d / ATTACK_TAU) * c;
        if (drop > 0.05) edit(i)[140] -= drop;
      }
    }

    // 3b. Smooth phrase-final pressure falloff, glottal abduction & LF tilt
    const lastLen = lastEv.hi - lastEv.lo;
    if (VOICED_SONORANTS.has(lastEv.symbol) && lastLen >= 4) {
      const wRel = Math.min(RELEASE_MAX_FRAMES, Math.max(2, Math.floor(lastLen * 0.45)));
      const tStart = lastEv.hi - wRel;
      for (let i = tStart; i < lastEv.hi; i++) {
        const c = sonorityContinuity(frames[i]);
        if (c < 0.25) continue;
        const u = (i - tStart + 0.5) / wRel;
        const s = u * u;
        const row = edit(i);
        row[140] -= RELEASE_DB * s * c;

        for (let b = 0; b < 5; b++) {
          const bandW = 0.4 + 0.15 * b;
          const a = clamp(row[129 + b], 0, 1);
          row[129 + b] = clamp(a + RELEASE_BREATH * s * c * bandW * (1 - a), 0, 1);
        }

        const tilt = RELEASE_TILT_DB * s * c;
        for (let k = 1; k < 129; k++) {
          row[k] -= tilt * Math.sqrt(k / 128);
        }
      }
    }

    start = end;
  }

  return fricativeFrames;
}
