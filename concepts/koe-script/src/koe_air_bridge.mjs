/**
 * koe_air_bridge.mjs — 本丸ドッキング層 (KoeScript AST / Voice CSS -> 55kHz 1D AirTracerTube Bridge)
 *
 * Translates 100% of `compileKoeScript` variable-dt vector spans (.koes dialogue, @voice CSS, .class,
 * @motif, |: repeat :|*N(drift), [.whisper], ~vib(), and @kf { o->e->a } blocks) into continuous
 * physical trajectories for the 24-cell 1D acoustic waveguide AirTracerTube — ZERO 10ms frame slicing!
 */

import {
  N_ORAL_CELLS,
  VOWEL_TUBE_TARGETS,
  CONSONANT_GESTURES,
  AirTracerTube
} from './air_tracer.mjs';
import { compileKoeScript } from './koe_script.mjs';
import {
  encodeWavToKoe,
  applyMasteringSoftLimiter
} from './koe_codec.mjs';
import { encodeRiffWav16 } from './wav_io.mjs';

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

const W_TUBE_TARGET = {
  ...VOWEL_TUBE_TARGETS.u,
  lipArea: 0.44,
  protrudeCm: 0.65
};

function getVowelTarget(key, fallbackKey = 'a') {
  if (key === 'w') return W_TUBE_TARGET;
  if (VOWEL_TUBE_TARGETS[key]) return VOWEL_TUBE_TARGETS[key];
  if (VOWEL_TUBE_TARGETS[fallbackKey]) return VOWEL_TUBE_TARGETS[fallbackKey];
  return VOWEL_TUBE_TARGETS.a;
}

const KANA_STEM_TO_CONS = {
  'きゃ': 'ky', 'きゅ': 'ky', 'きょ': 'ky',
  'ぎゃ': 'gy', 'ぎゅ': 'gy', 'ぎょ': 'gy',
  'しゃ': 'sh', 'しゅ': 'sh', 'しょ': 'sh', 'しぇ': 'sh',
  'じゃ': 'j',  'じゅ': 'j',  'じょ': 'j',  'じぇ': 'j',
  'ちゃ': 'ch', 'ちゅ': 'ch', 'ちょ': 'ch', 'ちぇ': 'ch',
  'にゃ': 'ny', 'にゅ': 'ny', 'にょ': 'ny',
  'ひゃ': 'hy', 'ひゅ': 'hy', 'ひょ': 'hy',
  'びゃ': 'by', 'びゅ': 'by', 'びょ': 'by',
  'ぴゃ': 'py', 'ぴゅ': 'py', 'ぴょ': 'py',
  'みゃ': 'my', 'みゅ': 'my', 'みょ': 'my',
  'りゃ': 'ry', 'りゅ': 'ry', 'りょ': 'ry',
  'ふぁ': 'f',  'ふぃ': 'f',  'ふぇ': 'f',  'ふぉ': 'f',
  'てぃ': 't',  'でぃ': 'd',  'とぅ': 't',  'どぅ': 'd',
  'つぁ': 'ts', 'つぃ': 'ts', 'つぇ': 'ts', 'つぉ': 'ts',
  'か': 'k', 'き': 'ky', 'く': 'k', 'け': 'k', 'こ': 'k',
  'が': 'g', 'ぎ': 'gy', 'ぐ': 'g', 'げ': 'g', 'ご': 'g',
  'さ': 's', 'し': 'sh', 'す': 's', 'せ': 's', 'そ': 's',
  'ざ': 'z', 'じ': 'j',  'ず': 'z', 'ぜ': 'z', 'ぞ': 'z',
  'た': 't', 'ち': 'ch', 'つ': 'ts', 'て': 't', 'と': 't',
  'だ': 'd', 'ぢ': 'j',  'づ': 'z', 'で': 'd', 'ど': 'd',
  'な': 'n', 'に': 'ny', 'ぬ': 'n', 'ね': 'n', 'の': 'n',
  'は': 'h', 'ひ': 'hy', 'ふ': 'f', 'へ': 'h', 'ほ': 'h',
  'ば': 'b', 'び': 'by', 'ぶ': 'b', 'べ': 'b', 'ぼ': 'b',
  'ぱ': 'p', 'ぴ': 'py', 'ぷ': 'p', 'ぺ': 'p', 'ぽ': 'p',
  'ま': 'm', 'み': 'my', 'む': 'm', 'め': 'm', 'も': 'm',
  'や': 'y', 'ゆ': 'y',  'よ': 'y',
  'ら': 'r', 'り': 'ry', 'る': 'r', 'れ': 'r', 'ろ': 'r',
  'わ': 'w', 'ゔ': 'b'
};

function inferConsCodeFromKeyframe(kf) {
  if (kf.onsetCons && CONSONANT_GESTURES[kf.onsetCons]) return kf.onsetCons;
  const lbl = String(kf.sourceLabel || '');
  const stem = lbl.split(/[:(]/)[0].trim();
  if (stem.length >= 2 && KANA_STEM_TO_CONS[stem.slice(0, 2)]) return KANA_STEM_TO_CONS[stem.slice(0, 2)];
  if (stem.length >= 1 && KANA_STEM_TO_CONS[stem[0]]) return KANA_STEM_TO_CONS[stem[0]];
  if (kf.airKey && CONSONANT_GESTURES[kf.airKey]) return kf.airKey;
  return '';
}

function shapeCurve(u, curve) {
  const x = clamp(u, 0.0, 1.0);
  if (curve === 'step') return 0.0;
  if (curve === 'linear') return x;
  if (curve === 'easein') return x * x;
  if (curve === 'easeout') return 1.0 - (1.0 - x) * (1.0 - x);
  return x * x * (3.0 - 2.0 * x);
}

/**
 * Trace a compiled `compileKoeScript` AST directly through the 55 kHz 1D AirTracerTube!
 */
export function traceCompiledKoeScript(compiled, opts = {}) {
  const sampleRate = opts.sampleRate ?? 24000;
  const registerMode = opts.registerMode || 'auto';
  const kfs = compiled.keyframes || [];

  // Build exact physical span boundaries [t0, t1] in seconds + consonant gesture envelopes
  const spans = [];
  let cursorSec = 0.0;
  for (let i = 0; i < kfs.length; i++) {
    const kf = kfs[i];
    const durSec = Math.max(0.002, (kf.dtMs || 10.0) / 1000.0);
    let consCode = inferConsCodeFromKeyframe(kf);
    // Geminate 'っ' pre-holds the upcoming consonant's exact place of articulation!
    if (kf.sourceLabel === 'っ') {
      for (let look = i + 1; look < Math.min(kfs.length, i + 4); look++) {
        const nextC = inferConsCodeFromKeyframe(kfs[look]);
        if (nextC) { consCode = nextC; break; }
      }
    }
    const isVoiceBar = kf.vowelStart === 'voicebar';
    const isNasalSpan = kf.vowelStart === 'N' || String(kf.sourceLabel || '').endsWith(':nasal');
    const isConsClosure = kf.kind === 'closure' || kf.kind === 'tap' || isVoiceBar || String(kf.sourceLabel || '').endsWith(':nasal');
    const isConsNoise = kf.kind === 'burst' || kf.kind === 'fric' || kf.kind === 'aspir';

    spans.push({
      idx: i,
      t0: cursorSec,
      t1: cursorSec + durSec,
      durSec,
      kf,
      consCode,
      consSpec: consCode ? CONSONANT_GESTURES[consCode] : null,
      isVoiceBar,
      isNasalSpan,
      isConsClosure,
      isConsNoise
    });
    cursorSec += durSec;
  }

  // Add 85 ms natural acoustic ring-out tail
  const totalDurationSec = Math.max(0.05, cursorSec + 0.085);
  const totalSamples = Math.max(1, Math.round(totalDurationSec * sampleRate));
  const pcm = new Float32Array(totalSamples);
  const gainTrack = new Float32Array(totalSamples).fill(1.0);

  if (spans.length === 0) {
    const koeBytes = encodeWavToKoe(pcm, sampleRate);
    return { pcm, sampleRate, koeBytes, wavBytes: encodeRiffWav16(pcm, sampleRate), telemetry: [] };
  }

  const firstActive = spans.find(s => s.kf.kind !== 'silence') || spans[0];
  const initTractCm = clamp(17.55 * Math.pow(2.0, -(firstActive.kf.tractErb ?? 0.6) / 5.6), 12.2, 20.8);

  const tube = new AirTracerTube({
    baseTractCm: initTractCm,
    piriformScale: clamp(0.70 + (firstActive.kf.silkDb ?? 3.0) * 0.12, 0.05, 1.55),
    breathiness: 0.018,
    tension: 0.56,
    registerMode,
    seed: opts.seed ?? 0x6b6f6538
  });

  const initV = getVowelTarget(firstActive.kf.vowelStart, firstActive.kf.vowelEnd);
  const sPos = { x: initV.bodyPos, v: 0 };
  const sArea = { x: initV.bodyArea, v: 0 };
  const sSigma = { x: initV.bodySigma, v: 0 };
  const sPhar = { x: initV.pharArea, v: 0 };
  const sOral = { x: initV.oralArea, v: 0 };
  const sLip = { x: initV.lipArea, v: 0 };
  const sProt = { x: initV.protrudeCm, v: 0 };
  const sVelum = { x: initV.velumArea, v: 0 };
  const sAbd = { x: 0.70, v: 0 };
  let smoothTractCm = initTractCm;
  let smoothGainLin = 1.0;
  let lastVoicedF0 = clamp(firstActive.kf.f0StartHz || 235.0, 65.0, 880.0);

  const stepCritDamped = (st, target, tau, dt) => {
    const w = 1.0 / tau;
    const acc = w * w * (target - st.x) - 2.0 * w * st.v;
    st.v += acc * dt;
    st.x += st.v * dt;
  };

  const tiers = {
    body: { w: 0, place: 12, sigma: 1.9, minArea: 1.0 },
    tip:  { w: 0, place: 19.6, sigma: 1.1, minArea: 1.0 },
    lip:  { w: 0, place: 22.4, sigma: 1.25, minArea: 1.0 }
  };

  const ctrl = {
    bodyPos: sPos.x,
    bodyArea: sArea.x,
    bodySigma: sSigma.x,
    pharArea: sPhar.x,
    oralArea: sOral.x,
    lipArea: sLip.x,
    protrudeCm: sProt.x,
    velumArea: sVelum.x,
    glottalAbduction: sAbd.x,
    subglottalPressure: 0.0,
    f0Hz: lastVoicedF0,
    accentDrive: 0.0,
    registerMode,
    tiers,
    teethJet: 0.45,
    edgeDipole: 0.25,
    incisorArea: 0.0,
    sublingualCavity: 0.0
  };

  const captureTelemetry = opts.captureTelemetry !== false;
  const telemetry = [];
  let nextTelemTime = 0.0;

  let spanPtr = 0;
  let simTime = 0.0;
  let prevSimTime = 0.0;
  let prevSample = 0.0;
  let aaSample = 0.0;
  let outIdx = 0;
  let subTick = 0;

  while (outIdx < totalSamples) {
    const refreshGeom = (subTick & 7) === 0;
    subTick++;

    if (refreshGeom) {
      const dtBlock = tube.dt * 8.0;
      while (spanPtr < spans.length - 1 && simTime >= spans[spanPtr].t1) {
        spanPtr++;
      }
      const sp = spans[spanPtr];
      const kf = sp.kf;
      const inTail = simTime >= cursorSec;
      const uRaw = inTail ? 1.0 : clamp((simTime - sp.t0) / sp.durSec, 0.0, 1.0);
      const uCurve = shapeCurve(uRaw, kf.curve);

      // 1. Anticipatory vowel substrate (looks 18ms ahead across consonant closures!)
      let v0 = getVowelTarget(sp.isVoiceBar ? kf.vowelEnd : kf.vowelStart, kf.vowelEnd);
      let v1 = getVowelTarget(kf.vowelEnd, kf.vowelStart);
      if ((sp.isConsClosure || sp.isConsNoise) && spanPtr + 1 < spans.length) {
        const nextKf = spans[spanPtr + 1].kf;
        if (nextKf.kind === 'vowel') {
          v1 = getVowelTarget(nextKf.vowelStart, nextKf.vowelEnd);
        }
      }

      // Smooth Voice CSS body tract length & piriform luster
      const tgtTractCm = clamp(17.55 * Math.pow(2.0, -(kf.tractErb ?? 0.6) / 5.6), 12.2, 20.8);
      smoothTractCm += (tgtTractCm - smoothTractCm) * Math.min(1.0, dtBlock / 0.025);
      tube.baseTractCm = smoothTractCm;
      tube.piriformScale = clamp(0.70 + (kf.silkDb ?? 3.0) * 0.12, 0.05, 1.55);
      tube.tension = clamp(0.35 + (kf.hariDb ?? 8.5) * 0.025, 0.18, 0.86);

      // 2. Multi-tier consonant constriction evaluation (checks current & adjacent spans for smooth overlap)
      tiers.body.w = 0.0;
      tiers.tip.w  = 0.0;
      tiers.lip.w  = 0.0;
      let teethJet = 0.45;
      let edgeDipole = 0.25;
      let incisorArea = 0.0;
      let sublingualCavity = 0.0;
      let palatalPull = 0.0;
      let backRoundPull = 0.0;
      let consVelum = -1.0;
      let consAbd = 0.0;

      for (let j = Math.max(0, spanPtr - 1); j <= Math.min(spans.length - 1, spanPtr + 1); j++) {
        const cand = spans[j];
        const cg = cand.consSpec;
        if (!cg) continue;
        if (!cand.isConsClosure && !cand.isConsNoise && !(cand.idx === spanPtr && uRaw < 0.28 && cand.kf.postObstruent)) {
          continue;
        }

        let w = 0.0;
        let minA = cg.minArea;
        if (cand.isConsClosure) {
          if (simTime >= cand.t0 - 0.016 && simTime <= cand.t1 + 0.014) {
            if (simTime < cand.t0) {
              const s = (simTime - (cand.t0 - 0.016)) / 0.016;
              w = 0.5 * (1.0 - Math.cos(Math.PI * clamp(s, 0, 1)));
            } else if (simTime <= cand.t1) {
              w = 1.0;
            } else {
              const s = (simTime - cand.t1) / 0.014;
              w = 0.5 * (1.0 + Math.cos(Math.PI * clamp(s, 0, 1)));
            }
          }
        } else if (cand.isConsNoise) {
          if (cg.manner === 'stop') {
            // Burst release: rapidly opens from tight closure (0.002) -> open over burst span!
            if (simTime >= cand.t0 - 0.004 && simTime <= cand.t1 + 0.010) {
              const s = clamp((simTime - cand.t0) / Math.max(0.008, cand.durSec + 0.008), 0, 1);
              w = 0.5 * (1.0 + Math.cos(Math.PI * s));
              minA = 0.018 + 0.22 * s;
            }
          } else {
            // Fricative / affricate / devoiced mora groove
            if (simTime >= cand.t0 - 0.014 && simTime <= cand.t1 + 0.016) {
              if (simTime < cand.t0) {
                const s = (simTime - (cand.t0 - 0.014)) / 0.014;
                w = 0.5 * (1.0 - Math.cos(Math.PI * clamp(s, 0, 1)));
              } else if (simTime <= cand.t1) {
                w = 1.0;
              } else {
                const s = (simTime - cand.t1) / 0.016;
                w = 0.5 * (1.0 + Math.cos(Math.PI * clamp(s, 0, 1)));
              }
              minA = cg.fricArea || cg.minArea;
            }
          }
        }

        if (w > 1e-3) {
          let place = cg.place;
          if (cg.coarticVelar) {
            const frontness = clamp((sPos.x - 10.5) / 5.5, -1.0, 1.0);
            place = 11.4 + 2.4 * frontness;
          }
          if (cg.tier !== 'glottis' && tiers[cg.tier] && w > tiers[cg.tier].w) {
            tiers[cg.tier].w = w;
            tiers[cg.tier].place = place;
            tiers[cg.tier].sigma = cg.sigma;
            tiers[cg.tier].minArea = minA;
          }
          teethJet = Math.max(teethJet, cg.teethJet * w);
          edgeDipole = Math.max(edgeDipole, (cg.edgeDipole ?? 0.25) * w);
          if (cg.incisorArea) incisorArea = Math.max(incisorArea, cg.incisorArea);
          if (cg.sublingualCavity) sublingualCavity = Math.max(sublingualCavity, cg.sublingualCavity);
          if (cg.velum > 0.1) consVelum = Math.max(consVelum, cg.velum * w);
          consAbd = Math.max(consAbd, cg.abd * w);
          if (cg.palatalize) palatalPull = Math.max(palatalPull, 0.45 * w);
          if (cg.backRound) backRoundPull = Math.max(backRoundPull, 0.55 * w);
        }
      }

      // 3. Continuous F0(t) + Vibrato + Subglottal Pressure + Gain Envelope
      let f0Hz = lastVoicedF0;
      if (!inTail) {
        if (typeof kf.evalF0 === 'function') {
          f0Hz = kf.evalF0(uRaw);
        } else if ((kf.f0StartHz || 0) > 40 || (kf.f0EndHz || 0) > 40) {
          const fA = kf.f0StartHz > 40 ? kf.f0StartHz : kf.f0EndHz;
          const fB = kf.f0EndHz > 40 ? kf.f0EndHz : kf.f0StartHz;
          f0Hz = fA * Math.pow(fB / fA, uCurve);
        } else {
          // Look ahead to upcoming voiced vowel pitch so vocal folds preset before VOT!
          for (let look = spanPtr + 1; look < Math.min(spans.length, spanPtr + 5); look++) {
            const nkf = spans[look].kf;
            if ((nkf.f0StartHz || 0) > 50) { f0Hz = nkf.f0StartHz; break; }
          }
        }
        if ((kf.vibRateHz || 0) > 0.2 && (kf.vibDepthSemi || 0) > 0.01 && !(kf.isPhraseTail && kf.tailStyle === 'sigh')) {
          const bloom = clamp((simTime - sp.t0) / 0.065, 0.25, 1.0);
          const semi = kf.vibDepthSemi * bloom * Math.sin(2.0 * Math.PI * kf.vibRateHz * (simTime - sp.t0));
          f0Hz *= Math.pow(2.0, semi / 12.0);
        }
        if (f0Hz > 50) lastVoicedF0 = f0Hz;
      }

      let pSub = 0.0;
      let targetAbd = 0.75;
      let accentDrive = 0.0;

      if (inTail || kf.kind === 'silence') {
        pSub = 0.0;
        targetAbd = 0.78;
      } else if (kf.kind === 'breath_in') {
        pSub = clamp(0.32 + 0.45 * (kf.air ?? 0.45), 0.15, 0.75);
        targetAbd = 0.95;
      } else if (kf.kind === 'closure') {
        // Keep subglottal pressure alive behind voiceless stop closure so P_oral charges up!
        pSub = 0.68;
        targetAbd = Math.max(0.68, consAbd);
      } else {
        const vLevel = clamp(kf.voicing ?? 0.95, 0.0, 1.0);
        const airLevel = clamp(kf.air ?? 0.14, 0.0, 1.0);
        tube.breathiness = clamp(0.012 + airLevel * 0.14 + (kf.shimmer ?? 0.04) * 0.12, 0.004, 0.45);
        targetAbd = clamp(Math.max(consAbd * 0.85, (1.0 - vLevel) * 0.92), 0.0, 0.96);
        // Phrase-internal accent adduction drive derived from instantaneous F0 elevation & tail style
        const relPitchSemi = 12.0 * Math.log2(clamp(f0Hz, 65, 900) / Math.max(90, lastVoicedF0 * 0.92));
        const tailDrop = kf.isPhraseTail && kf.tailStyle === 'sigh' ? -0.35 * uRaw : 0.0;
        accentDrive = clamp(relPitchSemi * 0.14 + tailDrop, -0.45, 0.90);
        pSub = clamp(0.76 + 0.06 * accentDrive, 0.28, 0.96);
        if (kf.isPhraseTail) {
          if (kf.tailStyle === 'sigh') {
            f0Hz *= (1.0 - 0.082 * uRaw);
            pSub *= (1.0 - 0.36 * Math.pow(uRaw, 1.5));
          } else if (kf.tailStyle === 'bounce') {
            f0Hz *= (1.0 + 0.046 * Math.sin(Math.PI * Math.pow(clamp(uRaw, 0.0, 1.0), 0.78)));
            pSub *= (1.0 - 0.20 * Math.pow(uRaw, 1.9));
          } else {
            pSub *= (1.0 - 0.24 * Math.pow(uRaw, 1.8));
          }
        }
      }

      // Expressive gainDb offset (e.g. |: おーい :|*4(gain=-2.2dB), .soft, .hype, @kf fadeouts)
      const activeGainDb = (inTail || kf.kind === 'silence' || kf.kind === 'closure')
        ? 0.0
        : clamp(kf.gainDb ?? 0.0, -28.0, 12.0);
      const tgtGainLin = Math.pow(10.0, activeGainDb / 20.0);
      smoothGainLin += (tgtGainLin - smoothGainLin) * Math.min(1.0, dtBlock / 0.018);

      // Interpolate vowel tube substrate targets
      const lerp = (a, b) => a + (b - a) * uCurve;
      let tgtPos   = lerp(v0.bodyPos,    v1.bodyPos);
      let tgtBodyA = lerp(v0.bodyArea,   v1.bodyArea);
      let tgtSigma = lerp(v0.bodySigma,  v1.bodySigma);
      let tgtPharA = lerp(v0.pharArea,   v1.pharArea);
      let tgtOralA = lerp(v0.oralArea,   v1.oralArea);
      let tgtLipA  = lerp(v0.lipArea,    v1.lipArea);
      let tgtProt  = lerp(v0.protrudeCm, v1.protrudeCm);
      let lookaheadNasal = sp.isNasalSpan ? 1.22 : 0.001;
      for (let look = spanPtr + 1; look < Math.min(spans.length, spanPtr + 3); look++) {
        if (spans[look].isNasalSpan && simTime >= spans[look].t0 - 0.035) {
          lookaheadNasal = Math.max(lookaheadNasal, 1.15);
        }
      }
      let tgtVelum = Math.max(lerp(v0.velumArea, v1.velumArea), lookaheadNasal);
      if (consVelum > 0.05) tgtVelum = Math.max(tgtVelum, consVelum);

      tgtPos   = tgtPos   * (1.0 - palatalPull) + VOWEL_TUBE_TARGETS.i.bodyPos  * palatalPull;
      tgtBodyA = tgtBodyA * (1.0 - palatalPull) + 0.42 * palatalPull;
      tgtPharA = tgtPharA * (1.0 - palatalPull) + VOWEL_TUBE_TARGETS.i.pharArea * palatalPull;
      tgtProt  = tgtProt  * (1.0 - backRoundPull) + 0.65 * backRoundPull;

      stepCritDamped(sPos,   tgtPos,    0.032, dtBlock);
      stepCritDamped(sArea,  tgtBodyA,  0.028, dtBlock);
      stepCritDamped(sSigma, tgtSigma,  0.034, dtBlock);
      stepCritDamped(sPhar,  tgtPharA,  0.034, dtBlock);
      stepCritDamped(sOral,  tgtOralA,  0.032, dtBlock);
      stepCritDamped(sLip,   tgtLipA,   0.020, dtBlock);
      stepCritDamped(sProt,  tgtProt,   0.034, dtBlock);
      stepCritDamped(sVelum, tgtVelum,  0.010, dtBlock);
      stepCritDamped(sAbd,   targetAbd, 0.008, dtBlock);

      ctrl.bodyPos = sPos.x;
      ctrl.bodyArea = sArea.x;
      ctrl.bodySigma = sSigma.x;
      ctrl.pharArea = sPhar.x;
      ctrl.oralArea = sOral.x;
      ctrl.lipArea = sLip.x;
      ctrl.protrudeCm = sProt.x;
      ctrl.velumArea = sVelum.x;
      ctrl.glottalAbduction = sAbd.x;
      ctrl.subglottalPressure = pSub;
      ctrl.f0Hz = clamp(f0Hz, 55.0, 960.0);
      ctrl.accentDrive = accentDrive;
      ctrl.epilarynxArea = clamp(0.82 * Math.pow(2.0, -(kf.silkDb ?? 3.0) / 6.5), 0.38, 1.85);
      ctrl.silkDb = kf.silkDb ?? 3.0;
      ctrl.teethJet = teethJet;
      ctrl.edgeDipole = edgeDipole;
      ctrl.incisorArea = incisorArea;
      ctrl.sublingualCavity = sublingualCavity;
    }

    const res = tube.step(ctrl, refreshGeom);
    const alphaAa = tube.alphaAa;
    aaSample = (1.0 - alphaAa) * res.sample + alphaAa * aaSample;

    prevSimTime = simTime;
    simTime += res.dt;

    if (captureTelemetry && simTime >= nextTelemTime) {
      const pProf = tube.snapshotPressureProfile();
      telemetry.push({
        t: Number(simTime.toFixed(4)),
        f0Hz: Number(ctrl.f0Hz.toFixed(1)),
        pOral: Number(tube.pOral.toFixed(3)),
        reynolds: Number(tube.lastReynolds.toFixed(3)),
        velumArea: Number(sVelum.x.toFixed(3)),
        effTractCm: Number(res.effTractCm.toFixed(2)),
        aCT: Number(tube.regState.aCT.toFixed(3)),
        aTA: Number(tube.regState.aTA.toFixed(3)),
        register: tube.regState.registerLabel,
        label: spans[spanPtr]?.kf?.sourceLabel || '',
        areas: Array.from(tube.areas, v => Number(v.toFixed(3))),
        pressure: Array.from(pProf, v => Number(v.toFixed(4)))
      });
      nextTelemTime += 0.010;
    }

    while (outIdx < totalSamples) {
      const tOut = outIdx / sampleRate;
      if (tOut > simTime) break;
      const frac = simTime > prevSimTime ? (tOut - prevSimTime) / (simTime - prevSimTime) : 1.0;
      const tailEnv = tOut >= cursorSec ? 0.5 * (1.0 + Math.cos(Math.PI * clamp((tOut - cursorSec) / 0.022, 0.0, 1.0))) : 1.0;
      pcm[outIdx] = (prevSample + (aaSample - prevSample) * clamp(frac, 0.0, 1.0)) * smoothGainLin * tailEnv;
      gainTrack[outIdx] = smoothGainLin;
      outIdx++;
    }
    prevSample = aaSample;
  }

  // DC high-pass (~22 Hz) + reference loudness normalization (normalized to nominal 0dB gain peak so echo fades stay authentic!)
  let dcX = 0.0, dcY = 0.0;
  const rDc = 1.0 - (2.0 * Math.PI * 22.0) / sampleRate;
  let unscaledPeak = 1e-6;
  for (let i = 0; i < totalSamples; i++) {
    const x = pcm[i];
    const y = x - dcX + rDc * dcY;
    dcX = x; dcY = y;
    pcm[i] = y;
    const rawEquiv = Math.abs(y) / Math.max(0.25, gainTrack[i]);
    if (rawEquiv > unscaledPeak) unscaledPeak = rawEquiv;
  }

  if (unscaledPeak > 1e-4) {
    const normG = clamp(0.66 / unscaledPeak, 0.15, 32.0);
    for (let i = 0; i < totalSamples; i++) pcm[i] *= normG;
  }
  applyMasteringSoftLimiter(pcm, sampleRate, 0.91);

  const koeBytes = encodeWavToKoe(pcm, sampleRate);
  const wavBytes = encodeRiffWav16(pcm, sampleRate);

  return {
    ...compiled,
    engine: 'air',
    pcm,
    sr: sampleRate,
    sampleRate,
    koeBytes,
    wavBytes,
    telemetry
  };
}

/**
 * Compile & Air-Trace a KoeScript string + Voice CSS string in one call
 */
export function resolveKoeScriptWithAir(scriptText, voiceCssText = '', opts = {}) {
  const compiled = compileKoeScript(scriptText, voiceCssText, opts.defaultVoiceId || 'hikari');
  return traceCompiledKoeScript(compiled, opts);
}
