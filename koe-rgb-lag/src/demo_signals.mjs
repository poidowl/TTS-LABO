/**
 * src/demo_signals.mjs — Zero-dependency pure-JS physical cascade-resonator reference voices
 * for instant CLI self-test, unit testing, and browser workbench comparison.
 */

export function makeRng(seed = 2026) {
  let a = (seed ^ 0x6d2b79f5) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) / 4294967296.0);
  };
}

function cascadeResonator(fHz, bwHz, sr) {
  const r = Math.exp((-Math.PI * bwHz) / sr);
  const w0 = (2 * Math.PI * fHz) / sr;
  const a1 = 2 * r * Math.cos(w0);
  const a2 = -r * r;
  // Unity DC gain 1 - a1 - a2 (Klatt 1980 cascade vocal tract transfer function)
  const g = 1.0 - a1 - a2;
  let y1 = 0, y2 = 0;
  return (x) => {
    const y = g * x + a1 * y1 + a2 * y2;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function synthDemoVoice(preset = "female_natural", sr = 48000) {
  const rng = makeRng(2026);
  const durSec = 0.86;
  const N = Math.round(durSec * sr);
  const out = new Float32Array(N);

  const isMaleTract = preset === "male_falsetto" || preset === "male_chest";
  const isFalsetto = preset === "male_falsetto";
  const isFlatRobot = preset === "flat_robot";
  const baseF0 = preset === "male_chest" ? 120.0 : 252.0;
  const tractDiv = isMaleTract ? 1.42 : 1.0;

  // Klatt/Fant cascade 3-formant vocal tract + nasal & sibilant front-cavity resonators
  const r1 = cascadeResonator(840 / tractDiv, 85, sr);
  const r2 = cascadeResonator(1580 / tractDiv, 110, sr);
  const r3 = cascadeResonator(3120 / tractDiv, 160, sr);
  const rNasal = cascadeResonator(300 / tractDiv, 75, sr);
  const rSibil = cascadeResonator(3900 / tractDiv, 650, sr);

  let phase = 0;
  let glotLp = 0;
  let noiseLp = 0;
  let prevTract = 0;

  for (let i = 0; i < N; i++) {
    const tMs = (i / sr) * 1000;
    const prog = i / N;
    const wn = rng();
    noiseLp = 0.74 * noiseLp + 0.26 * wn;

    const fadeEdge = tMs < 22 ? tMs / 22 : (tMs > 795 ? Math.max(0, 1 - (tMs - 795) / 60) : 1.0);
    const lungEnv = isFlatRobot
      ? (tMs < 825 ? 0.90 : 0.0)
      : Math.max(0, (1.0 - 0.38 * prog) * fadeEdge);

    let f0 = baseF0;
    if (!isFlatRobot) {
      f0 = baseF0 * (1.0 + 0.11 * Math.sin(2 * Math.PI * 1.45 * (tMs / 1000)) - 0.14 * prog + 0.003 * noiseLp);
    }

    let mode = "vowel";
    if (tMs >= 105 && tMs < 148) mode = "seal";
    else if (tMs >= 148 && tMs < 166) mode = "burst";
    else if (tMs >= 270 && tMs < 360) mode = "fric";
    else if (tMs >= 465 && tMs < 498) mode = "seal";
    else if (tMs >= 498 && tMs < 518) mode = "burst";
    else if (tMs >= 620 && tMs < 675) mode = "nasal";

    phase += f0 / sr;
    if (phase >= 1.0) phase -= 1.0;

    let sample = 0;
    if (mode === "seal") {
      prevTract = 0;
      sample = 0;
    } else if (mode === "burst") {
      const bEnv = Math.exp(-(tMs - (tMs < 200 ? 148 : 498)) / 7.5);
      sample = (0.65 * (wn - noiseLp) + 2.2 * rSibil(wn - noiseLp)) * bEnv * 0.55 * lungEnv;
    } else if (mode === "fric") {
      const sEnv = Math.sin(Math.PI * ((tMs - 270) / 90));
      sample = (0.45 * (wn - noiseLp) + 2.6 * rSibil(wn - noiseLp)) * sEnv * 0.34 * lungEnv;
    } else {
      let gFlow = 0;
      if (isFalsetto) {
        // Symmetric open-chink falsetto glottal flow + unmodulated posterior chink aspiration
        const dome = Math.sin(2 * Math.PI * phase);
        gFlow = 0.65 * dome + 0.24 * Math.sin(4 * Math.PI * phase) + 0.12 * Math.sin(6 * Math.PI * phase) + 0.055 * wn;
        glotLp = 0.42 * glotLp + 0.58 * gFlow;
      } else {
        const oq = 0.56;
        if (phase < oq) {
          const u = phase / oq;
          gFlow = Math.pow(u, 1.45) * (1.0 - Math.pow(u, 5.2)) * 2.2;
        } else {
          gFlow = 0.0;
        }
        glotLp = 0.30 * glotLp + 0.70 * (gFlow + (isFlatRobot ? 0 : 0.012 * noiseLp));
      }

      let tractOut = 0;
      if (mode === "nasal") {
        tractOut = rNasal(glotLp) * 1.35;
      } else {
        tractOut = r3(r2(r1(glotLp)));
      }
      // Lip radiation (+6 dB/oct 1st difference p_lip = dU_lip / dt)
      const rad = (tractOut - prevTract) * 9.5;
      prevTract = tractOut;
      sample = rad * lungEnv;
    }
    out[i] = sample;
  }

  let pk = 1e-6;
  for (let i = 0; i < N; i++) if (Math.abs(out[i]) > pk) pk = Math.abs(out[i]);
  for (let i = 0; i < N; i++) out[i] = (out[i] / pk) * 0.85;
  return { samples: out, sampleRate: sr };
}

export function generateReferenceClips(sr = 48000) {
  return {
    female_natural: { label: "短声道・自然抑揚 (12.8cm相当・252Hz)", ...synthDemoVoice("female_natural", sr) },
    male_falsetto:  { label: "長声道・裏声偽装 (18cm相当・252Hz裏声)", ...synthDemoVoice("male_falsetto", sr) },
    male_chest:     { label: "長声道・男地声 (18cm相当・120Hz)", ...synthDemoVoice("male_chest", sr) },
    flat_robot:     { label: "平坦ロボ声 (一定F0・肺減衰ゼロ)", ...synthDemoVoice("flat_robot", sr) }
  };
}
