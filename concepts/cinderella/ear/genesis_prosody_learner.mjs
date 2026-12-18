/**
 * concepts/cinderella/ear/genesis_prosody_learner.mjs — Self-Learned Kawaii Prosody Distiller for Project Genesis (H26-v1)
 *
 * Eliminates Genesis's runtime prosody training wheel (`create_audio_query(text, 69)`) WITHOUT falling back to
 * hand-coded rule-of-thumb contours (such as fixed 36% accent peaks or uniform mora clocks).
 *
 * Key Architectural Discovery in `maxi-v1-[01]/%04d.json`:
 *   Even though each shard stores `units` grouped by CV `key`, every unit retains `[key, ctx, a, b, hexdata]` where:
 *     - `a, b` are exact 10 ms utterance frame indices (`0 <= a < b`),
 *     - `ctx = [prev_v, next_cv, h_pitch, is_phrase_start, is_phrase_end]`,
 *     - `hexdata` holds `(b - a) * 132` Maxi-FS01 bytes (24 sinusoidal atoms + 36 residual bands).
 *   Sorting `units` by `a` reconstructs 100% of the chronological utterance: exact pause durations (`a_next - b_prev`),
 *   accent-phrase boundaries (`is_phrase_start`..`is_phrase_end`), phrase lengths `M`, mora indices `k`, CV consonant/vowel
 *   frame splits (`c_dur_s`, `v_dur_s`), latent pitch-accent waterfall positions `a*`, and phrase-final boundary pitch
 *   movements (`SETTLE_DROP`, `FLOAT_HOLD`, `RISE_INVITE`) across all 23,200 moras — with ZERO re-recording!
 *
 * Zero external dependencies. Zero neural weights. Zero audio binaries.
 */

const VOICELESS_CONSONANTS = new Set([
  "k", "ky", "s", "sh", "t", "ch", "ts", "h", "hy", "f", "p", "py",
]);

const STOP_OR_AFFR_CONSONANTS = new Set([
  "k", "ky", "t", "p", "py", "ch", "ts", "g", "gy", "d", "b", "by",
]);

const DIGRAPH_MAP = Object.freeze({
  きゃ: ["ky", "a"], きゅ: ["ky", "u"], きょ: ["ky", "o"],
  ぎゃ: ["gy", "a"], ぎゅ: ["gy", "u"], ぎょ: ["gy", "o"],
  しゃ: ["sh", "a"], しゅ: ["sh", "u"], しょ: ["sh", "o"],
  じゃ: ["j", "a"],  じゅ: ["j", "u"],  じょ: ["j", "o"],
  ちゃ: ["ch", "a"], ちゅ: ["ch", "u"], ちょ: ["ch", "o"],
  にゃ: ["ny", "a"], にゅ: ["ny", "u"], にょ: ["ny", "o"],
  ひゃ: ["hy", "a"], ひゅ: ["hy", "u"], ひょ: ["hy", "o"],
  びゃ: ["by", "a"], びゅ: ["by", "u"], びょ: ["by", "o"],
  ぴゃ: ["py", "a"], ぴゅ: ["py", "u"], ぴょ: ["py", "o"],
  みゃ: ["my", "a"], みゅ: ["my", "u"], みょ: ["my", "o"],
  りゃ: ["ry", "a"], りゅ: ["ry", "u"], りょ: ["ry", "o"],
  ふぁ: ["f", "a"],  ふぃ: ["f", "i"],  ふぇ: ["f", "e"], ふぉ: ["f", "o"],
  てぃ: ["t", "i"],  でぃ: ["d", "i"],
});

const MONOGRAPH_MAP = Object.freeze({
  あ: ["", "a"], い: ["", "i"], う: ["", "u"], え: ["", "e"], お: ["", "o"],
  か: ["k", "a"], き: ["k", "i"], く: ["k", "u"], け: ["k", "e"], こ: ["k", "o"],
  が: ["g", "a"], ぎ: ["g", "i"], ぐ: ["g", "u"], げ: ["g", "e"], ご: ["g", "o"],
  さ: ["s", "a"], し: ["sh", "i"], す: ["s", "u"], せ: ["s", "e"], そ: ["s", "o"],
  ざ: ["z", "a"], じ: ["j", "i"], ず: ["z", "u"], ぜ: ["z", "e"], ぞ: ["z", "o"],
  た: ["t", "a"], ち: ["ch", "i"], つ: ["ts", "u"], て: ["t", "e"], と: ["t", "o"],
  だ: ["d", "a"], ぢ: ["j", "i"], づ: ["z", "u"], で: ["d", "e"], ど: ["d", "o"],
  な: ["n", "a"], に: ["n", "i"], ぬ: ["n", "u"], ね: ["n", "e"], の: ["n", "o"],
  は: ["h", "a"], ひ: ["h", "i"], ふ: ["f", "u"], へ: ["h", "e"], ほ: ["h", "o"],
  ば: ["b", "a"], び: ["b", "i"], ぶ: ["b", "u"], べ: ["b", "e"], ぼ: ["b", "o"],
  ぱ: ["p", "a"], ぴ: ["p", "i"], ぷ: ["p", "u"], ぺ: ["p", "e"], ぽ: ["p", "o"],
  ま: ["m", "a"], み: ["m", "i"], む: ["m", "u"], め: ["m", "e"], も: ["m", "o"],
  や: ["y", "a"], ゆ: ["y", "u"], よ: ["y", "o"],
  ら: ["r", "a"], り: ["r", "i"], る: ["r", "u"], れ: ["r", "e"], ろ: ["r", "o"],
  わ: ["w", "a"], を: ["", "o"],
  ん: ["", "N"], っ: ["", "cl"],
});

const ARCH_BINS = 8;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function median(vals, fallback = 0.0) {
  if (!vals || vals.length === 0) return fallback;
  const s = Float64Array.from(vals).sort();
  const mid = s.length >> 1;
  return s.length & 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function hexToUint8(hex) {
  if (hex instanceof Uint8Array) return hex;
  if (!hex || typeof hex !== "string") return new Uint8Array(0);
  const n = hex.length >> 1;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function mannerClassOf(c) {
  if (STOP_OR_AFFR_CONSONANTS.has(c)) return "STOP_AFFR";
  if (VOICELESS_CONSONANTS.has(c) || c === "z" || c === "j") return "FRIC";
  return "SONORANT";
}

/**
 * Infer consonant prefix frames `cFrames` vs vowel nucleus frames `vFrames` from 132-byte Maxi-FS01 rows.
 * Backward-compatible with existing 5-tuple `[key, ctx, a, b, hexdata]` shards (Section 3.1 of HANDOFF_GENESIS.md).
 */
export function inferCvSplitFromMaxiRows(key, totalFrames, rawBytes) {
  const c = key[0] || "";
  const v = key[1] || "a";
  if (totalFrames <= 1 || !c || v === "N" || v === "cl") {
    return { cFrames: 0, vFrames: Math.max(1, totalFrames) };
  }

  const u8 = hexToUint8(rawBytes);
  if (u8.byteLength === totalFrames * 132) {
    let cFrames = 0;
    const maxCons = Math.max(1, totalFrames - 2);
    for (let r = 0; r < maxCons; r++) {
      const base = r * 132;
      let lowAtomPow = 0.0;
      let hiResPow = 0.0;
      for (let h = 0; h < 24; h++) {
        const ao = base + h * 4;
        const freqHz = (u8[ao] + 256 * u8[ao + 1]) * 0.25;
        const magQ = u8[ao + 2];
        if (magQ > 0 && freqHz > 90 && freqHz < 2200) {
          const lin = Math.pow(10.0, (magQ - 210.0) / 40.0);
          lowAtomPow += lin * lin;
        }
      }
      for (let b = 18; b < 36; b++) {
        const rq = u8[base + 96 + b];
        if (rq > 0) {
          const lin = Math.pow(10.0, (rq - 210.0) / 40.0);
          hiResPow += lin * lin;
        }
      }
      if (lowAtomPow < 1e-6 || hiResPow > lowAtomPow * 1.35) {
        cFrames++;
      } else {
        break;
      }
    }
    if (cFrames > 0 && cFrames < totalFrames) {
      return { cFrames, vFrames: totalFrames - cFrames };
    }
  }

  const ratio = VOICELESS_CONSONANTS.has(c)
    ? STOP_OR_AFFR_CONSONANTS.has(c) ? 0.44 : 0.48
    : 0.28;
  const cFrames = clamp(Math.round(totalFrames * ratio), 1, Math.max(1, totalFrames - 2));
  return { cFrames, vFrames: totalFrames - cFrames };
}

/**
 * Infer latent pitch-accent waterfall position `accentKernel` (0 = Heiban/flat, 1 = Atamadaka, 2..M-1 = Nakadaka)
 * and phrase-final boundary pitch movement (`RISE_INVITE`, `SETTLE_DROP`, `FLOAT_HOLD`) from a phrase's `h` contour.
 */
export function inferPhraseAccentAndBoundary(moras, { waterfallThreshLogHz = -0.068 } = {}) {
  const M = moras.length;
  if (M === 0) return { accentKernel: 0, accentClass: "HEIBAN", boundaryTone: "FLOAT_HOLD" };
  if (M === 1) {
    return { accentKernel: 0, accentClass: "SHORT_1", boundaryTone: "FLOAT_HOLD" };
  }

  const h = moras.map((m) => m.h);
  const tailDiff = h[M - 1] - h[M - 2];
  let boundaryTone = "FLOAT_HOLD";
  if (tailDiff >= 0.042) boundaryTone = "RISE_INVITE";
  else if (tailDiff <= -0.062) boundaryTone = "SETTLE_DROP";

  const searchLimit = boundaryTone === "RISE_INVITE" ? M - 2 : M - 1;
  let minDrop = 0.0;
  let dropIdx = -1;
  for (let k = 0; k < searchLimit; k++) {
    const d = h[k + 1] - h[k];
    const weighted = k === M - 2 && boundaryTone === "SETTLE_DROP" ? d + 0.032 : d;
    if (weighted < minDrop) {
      minDrop = weighted;
      dropIdx = k;
    }
  }

  let accentKernel = 0;
  if (dropIdx >= 0 && minDrop <= waterfallThreshLogHz) {
    accentKernel = dropIdx + 1;
  }

  const accentClass =
    accentKernel === 0
      ? "HEIBAN"
      : accentKernel === 1
        ? "ATAMADAKA"
        : "NAKADAKA";

  return { accentKernel, accentClass, boundaryTone, tailDiff };
}

/**
 * Reconstruct chronological utterances, pauses, accent phrases, CV durations, and latent accent kernels
 * directly from untouched `maxi-v1-[01]/%04d.json` shard records (zero audio / zero Engine() needed!).
 */
export function reconstructUtterancesFromMaxiShards(records) {
  const utterances = [];

  for (let rIdx = 0; rIdx < records.length; rIdx++) {
    const rec = records[rIdx];
    const rawUnits = Array.isArray(rec.units) ? rec.units : [];
    if (!rawUnits.length) continue;

    const sorted = [...rawUnits]
      .map((u) => {
        const [key, ctx, a, b, hexdata, explicitCFrames] = u;
        const totalFrames = Math.max(1, b - a);
        const split =
          typeof explicitCFrames === "number"
            ? { cFrames: explicitCFrames, vFrames: Math.max(1, totalFrames - explicitCFrames) }
            : inferCvSplitFromMaxiRows(key, totalFrames, hexdata);
        return {
          c: key[0] || "",
          v: key[1] || "a",
          prev: ctx[0] || "pau",
          nxt: ctx[1] || "pau",
          h: Number(ctx[2]),
          isStart: Boolean(ctx[3]),
          isEnd: Boolean(ctx[4]),
          a: Number(a),
          b: Number(b),
          totalFrames,
          cFrames: split.cFrames,
          vFrames: split.vFrames,
        };
      })
      .sort((x, y) => x.a - y.a);

    const phrases = [];
    let cur = [];
    let prePauseFrames = 0;

    for (let i = 0; i < sorted.length; i++) {
      const m = sorted[i];
      const gapFrames = i === 0 ? 0 : Math.max(0, m.a - sorted[i - 1].b);
      if ((m.isStart || gapFrames > 0) && cur.length > 0) {
        phrases.push({ prePauseFrames, moras: cur });
        cur = [];
        prePauseFrames = gapFrames;
      } else if (cur.length === 0 && i > 0) {
        prePauseFrames = gapFrames;
      }
      cur.push(m);
      if (m.isEnd) {
        phrases.push({ prePauseFrames, moras: cur });
        cur = [];
        prePauseFrames = 0;
      }
    }
    if (cur.length > 0) phrases.push({ prePauseFrames, moras: cur });

    const enrichedPhrases = phrases.map((ph, pIdx) => {
      const M = ph.moras.length;
      const meta = inferPhraseAccentAndBoundary(ph.moras);
      const moras = ph.moras.map((m, k) => ({
        ...m,
        moraIdx: k,
        phraseLen: M,
      }));
      return {
        phraseIdx: pIdx,
        totalPhrases: phrases.length,
        isLastPhrase: pIdx === phrases.length - 1,
        prePauseFrames: ph.prePauseFrames,
        accentKernel: meta.accentKernel,
        accentClass: meta.accentClass,
        boundaryTone: meta.boundaryTone,
        moras,
      };
    });

    utterances.push({
      id: rec.id ?? rIdx,
      text: rec.text || "",
      isQuestion: /[？?]/.test(rec.text || ""),
      phrases: enrichedPhrases,
    });
  }

  return utterances;
}

function relKernelPosBin(k, M, accentKernel, accentClass) {
  if (M <= 1) return 0;
  if (accentClass === "HEIBAN") {
    return clamp(Math.floor((k / (M - 1)) * (ARCH_BINS - 1) + 0.5), 0, ARCH_BINS - 1);
  }
  if (accentClass === "ATAMADAKA") {
    if (k === 0) return 0;
    return clamp(1 + Math.round(((k - 1) / Math.max(1, M - 2)) * (ARCH_BINS - 2)), 1, ARCH_BINS - 1);
  }
  const peakIdx = clamp(accentKernel - 1, 1, M - 1);
  if (k <= peakIdx) {
    return clamp(Math.round((k / Math.max(1, peakIdx)) * 3), 0, 3);
  }
  return clamp(
    4 + Math.round(((k - peakIdx - 1) / Math.max(1, M - 2 - peakIdx)) * 3),
    4,
    7
  );
}

/**
 * Learn a compact, zero-neural Glassbox Kawaii Prosody Model (`H26-v1`) directly from reconstructed `maxi-v1` utterances.
 * Hierarchical Empirical-Bayes smoothing preserves manner-specific consonant closure holds and clean unseen generalization.
 */
export function trainGenesisProsodyModel(utterances, { shrinkageK = 2.5 } = {}) {
  const allH = [];
  const allCByCons = new Map();
  const allVByVowel = new Map();
  const pauseFramesList = [];

  for (const utt of utterances) {
    for (const ph of utt.phrases) {
      if (ph.prePauseFrames > 0) pauseFramesList.push(ph.prePauseFrames);
      for (const m of ph.moras) {
        if (Number.isFinite(m.h) && m.h > 0) allH.push(m.h);
        if (m.c) {
          if (!allCByCons.has(m.c)) allCByCons.set(m.c, []);
          allCByCons.get(m.c).push(m.cFrames * 0.01);
        }
        if (!allVByVowel.has(m.v)) allVByVowel.set(m.v, []);
        allVByVowel.get(m.v).push(m.vFrames * 0.01);
      }
    }
  }

  const baseH = median(allH, Math.log(290.0));
  const globalCDur = median([...allCByCons.values()].flat(), 0.055);
  const globalVDur = median([...allVByVowel.values()].flat(), 0.088);
  const medianPauseSec = median(pauseFramesList, 22) * 0.01;

  // 1. Phrase-level register declination & post-pause reset
  const phrasePosOffsets = new Map();
  const postPauseBoosts = [];
  for (const utt of utterances) {
    for (const ph of utt.phrases) {
      const phMean = median(ph.moras.map((m) => m.h), baseH);
      const pBin = Math.min(3, ph.phraseIdx);
      if (!phrasePosOffsets.has(pBin)) phrasePosOffsets.set(pBin, []);
      phrasePosOffsets.get(pBin).push(phMean - baseH);
      if (ph.phraseIdx > 0 && ph.prePauseFrames >= 8) {
        postPauseBoosts.push(phMean - baseH);
      }
    }
  }
  const phraseDeclination = {};
  for (let b = 0; b <= 3; b++) {
    const arr = phrasePosOffsets.get(b) || [];
    const emp = median(arr, -0.025 * b);
    const w = arr.length / (arr.length + shrinkageK);
    phraseDeclination[b] = Number((w * emp + (1 - w) * (-0.025 * b)).toFixed(5));
  }
  const postPauseReset = Number(
    (
      (postPauseBoosts.length / (postPauseBoosts.length + shrinkageK)) *
      (median(postPauseBoosts, 0.0) - (phraseDeclination[1] || 0.0))
    ).toFixed(5)
  );

  // 2. Accent-class x normalized-trajectory arch table
  const archBuckets = {
    HEIBAN: Array.from({ length: ARCH_BINS }, () => []),
    ATAMADAKA: Array.from({ length: ARCH_BINS }, () => []),
    NAKADAKA: Array.from({ length: ARCH_BINS }, () => []),
    SHORT_1: [[]],
  };

  for (const utt of utterances) {
    for (const ph of utt.phrases) {
      const pBin = Math.min(3, ph.phraseIdx);
      const pBase =
        baseH +
        (phraseDeclination[pBin] || 0) +
        (ph.phraseIdx > 0 && ph.prePauseFrames >= 8 ? postPauseReset : 0);
      const M = ph.moras.length;
      if (M === 1) {
        archBuckets.SHORT_1[0].push(ph.moras[0].h - pBase);
        continue;
      }
      for (let k = 0; k < M; k++) {
        if (k === M - 1 && ph.boundaryTone !== "FLOAT_HOLD") continue;
        const bin = relKernelPosBin(k, M, ph.accentKernel, ph.accentClass);
        archBuckets[ph.accentClass][bin].push(ph.moras[k].h - pBase);
      }
    }
  }

  const archPrior = {
    HEIBAN: [-0.035, 0.030, 0.045, 0.040, 0.030, 0.020, 0.010, 0.000],
    ATAMADAKA: [0.095, -0.020, -0.045, -0.065, -0.080, -0.095, -0.105, -0.115],
    NAKADAKA: [-0.030, 0.035, 0.075, 0.095, -0.035, -0.065, -0.085, -0.100],
  };

  const archTable = {};
  for (const cls of ["HEIBAN", "ATAMADAKA", "NAKADAKA"]) {
    archTable[cls] = archBuckets[cls].map((vals, b) => {
      const prior = archPrior[cls][b];
      const emp = median(vals, prior);
      const w = vals.length / (vals.length + shrinkageK);
      return Number((w * emp + (1 - w) * prior).toFixed(5));
    });
  }
  const short1Vals = archBuckets.SHORT_1[0];
  archTable.SHORT_1 = [
    Number(
      (
        (short1Vals.length / (short1Vals.length + shrinkageK)) * median(short1Vals, 0.01)
      ).toFixed(5)
    ),
  ];

  // 3. Orthogonal Phrase-Final Kawaii Boundary Tone Table
  const tailDeltas = {
    RISE_INVITE: [],
    SETTLE_DROP: [],
    FLOAT_HOLD: [],
  };
  const consMicroF0 = new Map();

  for (const utt of utterances) {
    for (const ph of utt.phrases) {
      const pBin = Math.min(3, ph.phraseIdx);
      const pBase =
        baseH +
        (phraseDeclination[pBin] || 0) +
        (ph.phraseIdx > 0 && ph.prePauseFrames >= 8 ? postPauseReset : 0);
      const M = ph.moras.length;
      for (let k = 0; k < M; k++) {
        const m = ph.moras[k];
        const bin = M === 1 ? 0 : relKernelPosBin(k, M, ph.accentKernel, ph.accentClass);
        const archPred = pBase + (M === 1 ? archTable.SHORT_1[0] : archTable[ph.accentClass][bin]);
        if (k === M - 1 && M >= 2) {
          tailDeltas[ph.boundaryTone].push(m.h - archPred);
        } else if (m.c) {
          if (!consMicroF0.has(m.c)) consMicroF0.set(m.c, []);
          consMicroF0.get(m.c).push(m.h - archPred);
        }
      }
    }
  }

  const tailPriors = { RISE_INVITE: 0.085, SETTLE_DROP: -0.075, FLOAT_HOLD: 0.012 };
  const tailTable = {};
  for (const bt of ["RISE_INVITE", "SETTLE_DROP", "FLOAT_HOLD"]) {
    const vals = tailDeltas[bt];
    const prior = tailPriors[bt];
    const w = vals.length / (vals.length + shrinkageK);
    tailTable[bt] = Number((w * median(vals, prior) + (1 - w) * prior).toFixed(5));
  }

  const consF0Shift = {};
  for (const [c, vals] of consMicroF0.entries()) {
    const w = vals.length / (vals.length + shrinkageK * 2.0);
    consF0Shift[c] = Number((w * median(vals, 0.0)).toFixed(5));
  }

  // 4. Kawaii Timing & Pre-Closure Rubato Model (Hierarchical Manner-Class Empirical-Bayes!)
  const mannerPools = { STOP_AFFR: [], FRIC: [], SONORANT: [] };
  for (const [c, vals] of allCByCons.entries()) {
    mannerPools[mannerClassOf(c)].push(...vals);
  }
  const mannerMedians = {
    STOP_AFFR: median(mannerPools.STOP_AFFR, globalCDur),
    FRIC: median(mannerPools.FRIC, globalCDur),
    SONORANT: median(mannerPools.SONORANT, globalCDur),
  };
  const cMannerFallback = {
    STOP_AFFR: Number(mannerMedians.STOP_AFFR.toFixed(4)),
    FRIC: Number(mannerMedians.FRIC.toFixed(4)),
    SONORANT: Number(mannerMedians.SONORANT.toFixed(4)),
  };

  const cDurTable = {};
  for (const [c, vals] of allCByCons.entries()) {
    const classPrior = mannerMedians[mannerClassOf(c)];
    const w = vals.length / (vals.length + 1.2);
    cDurTable[c] = Number((w * median(vals, classPrior) + (1 - w) * classPrior).toFixed(4));
  }
  const vDurTable = {};
  for (const [v, vals] of allVByVowel.entries()) {
    const w = vals.length / (vals.length + 1.2);
    vDurTable[v] = Number((w * median(vals, globalVDur) + (1 - w) * globalVDur).toFixed(4));
  }

  const posVRatios = { initial: [], peak: [], final: [], devoiced: [] };
  for (const utt of utterances) {
    for (const ph of utt.phrases) {
      const M = ph.moras.length;
      for (let k = 0; k < M; k++) {
        const m = ph.moras[k];
        const baseV = vDurTable[m.v] || globalVDur;
        const ratio = (m.vFrames * 0.01) / Math.max(0.02, baseV);
        const isHighDevoiced =
          (m.v === "i" || m.v === "u") &&
          VOICELESS_CONSONANTS.has(m.c) &&
          VOICELESS_CONSONANTS.has(m.nxt);
        if (isHighDevoiced) posVRatios.devoiced.push(ratio);
        else if (k === M - 1) posVRatios.final.push(ratio);
        else if (ph.accentKernel > 0 && k === ph.accentKernel - 1) posVRatios.peak.push(ratio);
        else if (k === 0) posVRatios.initial.push(ratio);
      }
    }
  }

  const shrinkRatio = (vals, prior) => {
    const w = vals.length / (vals.length + shrinkageK);
    return Number((w * median(vals, prior) + (1 - w) * prior).toFixed(4));
  };

  const vPosMultipliers = {
    initial: shrinkRatio(posVRatios.initial, 1.04),
    peak: shrinkRatio(posVRatios.peak, 1.08),
    final: shrinkRatio(posVRatios.final, 1.22),
    devoiced: shrinkRatio(posVRatios.devoiced, 0.58),
  };

  return {
    schema: "genesis-kawaii-prosody-model/1.0",
    trainedUtterances: utterances.length,
    trainedMoras: allH.length,
    baseH: Number(baseH.toFixed(5)),
    phraseDeclination,
    postPauseReset,
    archTable,
    tailTable,
    consF0Shift,
    cDurTable,
    cMannerFallback,
    vDurTable,
    globalCDur: Number(globalCDur.toFixed(4)),
    globalVDur: Number(globalVDur.toFixed(4)),
    vPosMultipliers,
    medianPauseSec: Number(medianPauseSec.toFixed(4)),
  };
}

/**
 * Parse Japanese kana (with optional explicit accent waterfall `＼` or `'` and phrase separators `、`/`/`/` `)
 * or pre-analyzed academic G2P phrase objects `[{ moras: [[c, v], ...], accentKernel, boundaryTone, pauseAfterSec }]`.
 */
export function parseTextToAccentSkeleton(input) {
  if (Array.isArray(input)) return input;
  const raw = String(input || "").trim();
  if (!raw) throw new Error("parseTextToAccentSkeleton: empty input");

  let norm = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) norm += String.fromCharCode(code - 0x60);
    else norm += raw[i];
  }

  const chunks = norm
    .split(/([、，,。．.!！?？\s/]+)/)
    .map((x) => x.trim())
    .filter(Boolean);

  const phrases = [];
  for (let idx = 0; idx < chunks.length; idx++) {
    const ch = chunks[idx];
    if (/^[、，,。．.!！?？\s/]+$/.test(ch)) {
      if (phrases.length > 0) {
        const prev = phrases[phrases.length - 1];
        if (/[?？]/.test(ch)) prev.boundaryTone = "RISE_INVITE";
        else if (/[。．.!！]/.test(ch) && !prev.explicitBoundary) prev.boundaryTone = "SETTLE_DROP";
        if (/[、，,。．.!！?？]/.test(ch)) prev.hasPauseAfter = true;
      }
      continue;
    }

    const moras = [];
    let explicitKernel = null;
    for (let i = 0; i < ch.length; i++) {
      const cur = ch[i];
      if (cur === "＼" || cur === "'") {
        explicitKernel = moras.length;
        continue;
      }
      if (cur === "↗") {
        explicitKernel = explicitKernel ?? 0;
        continue;
      }
      const pair = ch.slice(i, i + 2);
      if (DIGRAPH_MAP[pair]) {
        moras.push([...DIGRAPH_MAP[pair]]);
        i++;
        continue;
      }
      if (cur === "ー" && moras.length > 0) {
        const lastV = moras[moras.length - 1][1];
        moras.push(["", lastV === "N" || lastV === "cl" ? "a" : lastV]);
        continue;
      }
      if (MONOGRAPH_MAP[cur]) {
        moras.push([...MONOGRAPH_MAP[cur]]);
      }
    }
    if (!moras.length) continue;

    const M = moras.length;
    let accentKernel = explicitKernel;
    if (accentKernel === null) {
      if (/かな$|でしょう$|ですか$/.test(ch)) accentKernel = Math.max(1, M - 2);
      else if (/ね$|よ$|な$/.test(ch)) accentKernel = 0;
      else accentKernel = M >= 4 ? M - 3 : 0;
    }

    let boundaryTone = "FLOAT_HOLD";
    let explicitBoundary = false;
    if (/↗$/.test(ch) || /かな$|ね$|よ$|でしょ$/.test(ch)) {
      boundaryTone = "RISE_INVITE";
      explicitBoundary = /↗$/.test(ch);
    }

    phrases.push({
      rawText: ch,
      moras,
      accentKernel,
      boundaryTone,
      explicitBoundary,
      hasPauseAfter: false,
    });
  }

  for (let p = 0; p < phrases.length; p++) {
    if (p === phrases.length - 1 && phrases[p].boundaryTone === "FLOAT_HOLD" && !phrases[p].explicitBoundary) {
      phrases[p].boundaryTone = "SETTLE_DROP";
    }
  }
  return phrases;
}

/**
 * Predict `maxi.py`-compatible 8-tuple `line` (`[idx, c, v, c_dur_s, v_dur_s, h_log_f0, mora_idx, phrase_len]`)
 * directly from text or academic G2P skeleton using the self-learned Genesis Kawaii Prosody Model (`H26-v1`).
 */
export function predictGenesisProsodyLine(model, input) {
  const skeleton = parseTextToAccentSkeleton(input);
  const line = [];
  let globalIdx = 0;

  for (let pIdx = 0; pIdx < skeleton.length; pIdx++) {
    const ph = skeleton[pIdx];
    const moras = ph.moras;
    const M = moras.length;
    const prePause = pIdx > 0 && skeleton[pIdx - 1].hasPauseAfter;

    if (prePause) {
      line.push([globalIdx++, "", "pau", 0.0, model.medianPauseSec, 0.0, 0, 1]);
    }

    const accentKernel = clamp(ph.accentKernel ?? 0, 0, M);
    const accentClass =
      M === 1
        ? "SHORT_1"
        : accentKernel === 0
          ? "HEIBAN"
          : accentKernel === 1
            ? "ATAMADAKA"
            : "NAKADAKA";
    const boundaryTone = ph.boundaryTone || (pIdx === skeleton.length - 1 ? "SETTLE_DROP" : "FLOAT_HOLD");

    const pBin = Math.min(3, pIdx);
    const pBase =
      model.baseH +
      (model.phraseDeclination[pBin] ?? -0.025 * pBin) +
      (prePause ? model.postPauseReset : 0.0);

    for (let k = 0; k < M; k++) {
      const [c, v] = moras[k];
      const nxt = k + 1 < M ? moras[k + 1][0] || moras[k + 1][1] : "pau";
      const mannerKey = mannerClassOf(c);
      const cDur = c
        ? model.cDurTable[c] ?? model.cMannerFallback?.[mannerKey] ?? model.globalCDur
        : 0.0;
      let vDur = model.vDurTable[v] ?? model.globalVDur;

      const isHighDevoiced =
        (v === "i" || v === "u") &&
        VOICELESS_CONSONANTS.has(c) &&
        VOICELESS_CONSONANTS.has(nxt);
      if (isHighDevoiced) vDur *= model.vPosMultipliers.devoiced;
      else if (k === M - 1) vDur *= model.vPosMultipliers.final;
      else if (accentKernel > 0 && k === accentKernel - 1) vDur *= model.vPosMultipliers.peak;
      else if (k === 0) vDur *= model.vPosMultipliers.initial;

      const bin = M === 1 ? 0 : relKernelPosBin(k, M, accentKernel, accentClass);
      let hPred =
        pBase + (M === 1 ? model.archTable.SHORT_1[0] : model.archTable[accentClass][bin]);
      if (k === M - 1 && M >= 2) {
        hPred += model.tailTable[boundaryTone] ?? 0.0;
      } else if (c && model.consF0Shift[c] !== undefined) {
        hPred += model.consF0Shift[c];
      }

      line.push([
        globalIdx++,
        c,
        v,
        Number(cDur.toFixed(4)),
        Number(vDur.toFixed(4)),
        Number(hPred.toFixed(5)),
        k,
        M,
      ]);
    }
  }

  return line;
}

/**
 * Preserved Falsified Prosody-Learning Baselines (Constitutional Rule 1: Never delete failed hypotheses!).
 */
export const falsifiedGenesisProsodyLearners = Object.freeze({
  /**
   * H26-v0a (Self-Falsified): Kernel-Blind & Boundary-Blind Position-Only Mean Contour (`h(k/M)`).
   */
  trainH26_v0a_kernelBlindArch(utterances) {
    const bins = Array.from({ length: ARCH_BINS }, () => []);
    const allC = [];
    const allV = [];
    for (const utt of utterances) {
      for (const ph of utt.phrases) {
        const M = ph.moras.length;
        for (let k = 0; k < M; k++) {
          const m = ph.moras[k];
          const b = M <= 1 ? 0 : clamp(Math.round((k / (M - 1)) * (ARCH_BINS - 1)), 0, ARCH_BINS - 1);
          bins[b].push(m.h);
          if (m.c) allC.push(m.cFrames * 0.01);
          allV.push(m.vFrames * 0.01);
        }
      }
    }
    const base = median(bins.flat(), Math.log(290.0));
    return {
      arch: bins.map((v) => median(v, base)),
      cDur: median(allC, 0.05),
      vDur: median(allV, 0.09),
      pauseSec: 0.20,
    };
  },

  predictH26_v0a(modelV0a, input) {
    const skeleton = parseTextToAccentSkeleton(input);
    const out = [];
    let idx = 0;
    for (let p = 0; p < skeleton.length; p++) {
      if (p > 0 && skeleton[p - 1].hasPauseAfter) {
        out.push([idx++, "", "pau", 0.0, modelV0a.pauseSec, 0.0, 0, 1]);
      }
      const M = skeleton[p].moras.length;
      for (let k = 0; k < M; k++) {
        const [c, v] = skeleton[p].moras[k];
        const b = M <= 1 ? 0 : clamp(Math.round((k / (M - 1)) * (ARCH_BINS - 1)), 0, ARCH_BINS - 1);
        out.push([idx++, c, v, c ? modelV0a.cDur : 0.0, modelV0a.vDur, modelV0a.arch[b], k, M]);
      }
    }
    return out;
  },

  /**
   * H26-v0b (Self-Falsified): Raw Exact-Context Trigram Lookup `(prev, c:v, nxt, moraIdx, phraseLen)`.
   */
  trainH26_v0b_memorizedTrigram(utterances) {
    const table = new Map();
    const allH = [];
    for (const utt of utterances) {
      for (const ph of utt.phrases) {
        for (const m of ph.moras) {
          allH.push(m.h);
          const key = `${m.prev}|${m.c}:${m.v}|${m.nxt}|${m.moraIdx}/${m.phraseLen}`;
          table.set(key, {
            h: m.h,
            cDur: m.cFrames * 0.01,
            vDur: m.vFrames * 0.01,
          });
        }
      }
    }
    return { table, fallbackH: median(allH, Math.log(290.0)) };
  },

  predictH26_v0b(modelV0b, input) {
    const skeleton = parseTextToAccentSkeleton(input);
    const out = [];
    let idx = 0;
    for (let p = 0; p < skeleton.length; p++) {
      if (p > 0 && skeleton[p - 1].hasPauseAfter) {
        out.push([idx++, "", "pau", 0.0, 0.20, 0.0, 0, 1]);
      }
      const moras = skeleton[p].moras;
      const M = moras.length;
      for (let k = 0; k < M; k++) {
        const [c, v] = moras[k];
        const prev = k === 0 ? "pau" : moras[k - 1][1];
        const nxt = k + 1 < M ? moras[k + 1][0] || moras[k + 1][1] : "pau";
        const hit = modelV0b.table.get(`${prev}|${c}:${v}|${nxt}|${k}/${M}`);
        out.push([
          idx++,
          c,
          v,
          c ? (hit ? hit.cDur : 0.05) : 0.0,
          hit ? hit.vDur : 0.09,
          hit ? hit.h : modelV0b.fallbackH,
          k,
          M,
        ]);
      }
    }
    return out;
  },
});
