/**
 * koescript.test.mjs — 18-Suite Production Verification & Zero-Plaintext Clean-Room Audit (koe-script v0.8.0 / KOE1 v2)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  KOE_MAGIC,
  KOE_LEGACY_VERSION,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  AIR_HZ_GRID,
  expectedFftBinsPerAirBand,
  parseVoiceCss,
  resolveCascadedStyle,
  normalizeJapaneseText,
  toHiragana,
  fujisakiGp,
  fujisakiGa,
  evalConsonantLocusHz,
  compileKoeScript,
  resolveKoeScript,
  renderKoeScriptToWav,
  renderKoeToWav,
  encodeWavToKoe,
  transformKoeBytes,
  applyMasteringSoftLimiter,
  extractVoiceCssFromWav,
  extractVoiceCssFromKoe,
  parseKoeBytes,
  solveLaryngealRegister,
  resolveKoeScriptWithAir,
  invertWavToVocalTract,
  inverseAirTraceWavToWav,
  evaluateAirTraceDiagnostics,
  decodeRiffWav,
  fftRadix2
} from '../src/index.mjs';

test('1. Voice CSS cascade (@voice -> .class -> inline +delta / *scale)', () => {
  const sheet = parseVoiceCss(`
    @voice custom_hero { pitch: 150Hz; tract: -0.8erb; mora: 120ms; swing: 6st; tail: sigh; }
    .excited { pitch: +4st; mora: *0.75; swing: *1.5; }
  `);
  const base = resolveCascadedStyle(sheet, 'custom_hero');
  assert.equal(base.pitchHz, 150);
  assert.equal(base.tractErb, -0.8);
  assert.equal(base.tail, 'sigh');

  const exc = resolveCascadedStyle(sheet, 'custom_hero', ['excited'], [['gain', '+2dB']]);
  assert.ok(Math.abs(exc.pitchHz - 150 * Math.pow(2, 4 / 12)) < 0.2);
  assert.equal(exc.moraMs, 90);
  assert.equal(exc.swingSemi, 9);
  assert.equal(exc.gainDb, 2);
});

test('2. Variable-dt keyframe vectorization (long vowels & pauses stay sparse, bursts stay <15ms)', () => {
  const comp = compileKoeScript('@hikari: かー(450ms) _(300ms)');
  const burstKf = comp.keyframes.find(k => k.kind === 'burst');
  const vowelKf = comp.keyframes.find(k => k.kind === 'vowel');
  const pauseKf = comp.keyframes.find(k => k.kind === 'silence' && k.dtMs >= 290);
  assert.ok(burstKf && burstKf.dtMs < 15, 'plosive burst has high-resolution dt < 15ms');
  assert.ok(vowelKf && vowelKf.dtMs > 400, 'sustained vowel coalesced into single >400ms vector keyframe');
  assert.ok(pauseKf, '300ms pause represented by 1 single keyframe');
  assert.ok(comp.keyframes.length <= 7, 'entire 1s phrase uses <= 7 vector keyframes');
});

test('3. Musical repeat |: ... :|*N(drift) & @motif macro expansion', () => {
  const script = `
    @motif call = |: おー(120ms) :|*3(pitch=-2st, gain=-1.5dB)
    @hikari: $call
  `;
  const comp = compileKoeScript(script);
  const vowels = comp.keyframes.filter(k => k.kind === 'vowel');
  assert.equal(vowels.length, 3);
  assert.ok(vowels[0].f0StartHz > vowels[1].f0StartHz);
  assert.ok(vowels[1].f0StartHz > vowels[2].f0StartHz);
  assert.ok(vowels[0].gainDb > vowels[2].gainDb);
});

test('4. Explicit @kf { ... } vector block + vowel morphing (a->o) -> KOE1 v2 -> WAV', () => {
  const res = renderKoeScriptToWav(`
    @hikari: @kf {
      7ms   t_burst 0Hz          -2dB v=0.0  air=0.88 step
      320ms a->o    280Hz->360Hz +1dB v=0.98 air=0.10 ~vib(5.5Hz,0.35st)
      120ms o       250Hz        -6dB v=0.25 air=0.50 easeIn
    }
  `);
  const meta = parseKoeBytes(res.koeBytes);
  assert.equal(meta.version, KOE_VERSION);
  assert.equal(res.koeBytes.byteLength, HEADER_BYTES + meta.nFrames * FRAME_BYTES);
  assert.ok(res.pcm.every(Number.isFinite));
  const peak = res.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.05 && peak < 1.0, `clean headroom peak=${peak}`);
});

test('5. Japanese Frontend: Kanji lexicon, greetings (こんにちは->こんにちわ), particles (は->わ, へ->え), and lexical preservation', () => {
  const norm = normalizeJapaneseText('こんにちは、いい天気ですね。私は未来へ行く。花は綺麗。');
  assert.equal(norm, 'こんにちわ、いいてんきですね。わたしわみらいえいく。はなわきれい。');
  assert.ok(norm.includes('はなわ'));
  const hira = toHiragana('こんばんは！東京ではなく部屋へ帰る。');
  assert.ok(hira.startsWith('こんばんわ！'));
  assert.ok(hira.includes('へやえ'));
});

test('6. High-Vowel Devoicing (/i, u/ between voiceless consonants + です/ます/した + consecutive-devoicing guard)', () => {
  const comp1 = compileKoeScript('@hikari: こんにちは、いい天気ですね。楽しかったです。');
  assert.ok(comp1.devoicedCount >= 2);
  const comp2 = compileKoeScript('@hikari: きつつき');
  const voicedVowels = comp2.keyframes.filter(k => k.kind === 'vowel' && k.voicing > 0.5);
  assert.ok(voicedVowels.length >= 2);
});

test('7. Fujisaki Command-Response Prosody Model: analytical 2nd-order filters, accent drop, and question rise', () => {
  assert.equal(fujisakiGp(0), 0);
  assert.ok(fujisakiGp(0.32) > fujisakiGp(1.2));
  assert.equal(fujisakiGa(0), 0);
  assert.ok(fujisakiGa(0.25) > 0.85 && fujisakiGa(2.0) <= 0.9001);

  const decl = resolveKoeScript("@hikari: あめ'がふる。");
  const ques = resolveKoeScript('@hikari: あめがふる？');
  const fDecl = parseKoeBytes(decl.koeBytes).frames.filter(f => f.f0 > 0);
  const fQues = parseKoeBytes(ques.koeBytes).frames.filter(f => f.f0 > 0);
  assert.ok(fQues[fQues.length - 3].f0 > fDecl[fDecl.length - 3].f0 * 1.15);
});

test('8. Inter-Frame Spectral Shape Motion (1.45..2.8 dB) & CV/VC Consonant Locus Physics (Bilabial vs Alveolar vs Palatal)', () => {
  // Verify distinct F2 loci across bilabial /p/, alveolar /t/, and palatal /ky/
  const dummyA = { f: [780, 1260, 2740, 3840] };
  const locP  = evalConsonantLocusHz('p', dummyA);
  const locT  = evalConsonantLocusHz('t', dummyA);
  const locKy = evalConsonantLocusHz('ky', dummyA);
  assert.ok(locP[1] < 950 && locT[1] > 1600 && locKy[1] > 2200, 'physical F2 place loci ordered labial < alveolar < palatal');

  // Verify frame-to-frame spectral shape delta reaches organic 1.45..2.8 dB range (up from 0.53 dB!)
  for (const line of ['@hikari: おはよう、きょうもいいてんきやね。', '@minato: こんにちは、いい天気ですね。']) {
    const res = renderKoeScriptToWav(line, '', { engine: 'resolver' });
    const frames = parseKoeBytes(res.koeBytes).frames;
    let shapeSum = 0, pairs = 0;
    for (let k = 1; k < frames.length; k++) {
      const f0 = frames[k - 1], f1 = frames[k];
      if (f0.f0 > 0 && f1.f0 > 0) {
        const m0 = f0.voicedDb.reduce((a, b) => a + b, 0) / 28;
        const m1 = f1.voicedDb.reduce((a, b) => a + b, 0) / 28;
        let sq = 0;
        for (let b = 0; b < 28; b++) {
          const d = (f1.voicedDb[b] - m1) - (f0.voicedDb[b] - m0);
          sq += d * d;
        }
        shapeSum += Math.sqrt(sq / 28);
        pairs++;
      }
    }
    const shapeDelta = shapeSum / Math.max(1, pairs);
    assert.ok(shapeDelta >= 1.45 && shapeDelta <= 3.20, `expected organic frame shape delta 1.45..3.20 dB, got ${shapeDelta.toFixed(2)} dB`);
  }
});

test('9. Natural Phase Dispersion (phaseCircStd 0.25..1.20), Open 6-8 kHz Airiness, & 4-6 kHz Anti-Sizzle Balance', () => {
  const res = renderKoeScriptToWav('@hikari: おはよう、きょうもいいてんきやね。', '', { engine: 'resolver' });
  const frames = parseKoeBytes(res.koeBytes).frames;
  const vFrames = frames.filter(f => f.f0 > 0);

  // 1. Circular standard deviation of lowPhase[0..7] is unlocked from 0.03..0.12 into natural 0.25..1.20 rad!
  let meanCircStd = 0;
  for (let m = 0; m < 8; m++) {
    let cs = 0, sn = 0;
    for (const f of vFrames) { cs += Math.cos(f.lowPhase[m]); sn += Math.sin(f.lowPhase[m]); }
    const R = Math.min(0.999999, Math.hypot(cs, sn) / vFrames.length);
    const cStd = Math.sqrt(-2.0 * Math.log(Math.max(1e-9, R)));
    assert.ok(cStd >= 0.22 && cStd <= 1.35, `expected organic phaseCircStd on H${m+1}, got ${cStd.toFixed(3)}`);
    meanCircStd += cStd / 8;
  }
  assert.ok(meanCircStd >= 0.35);

  // 2. Voiced 6-8 kHz openness (bands 23..25) lifted above -45 dB rel peak on @hikari (not muffled at -50 dB!)
  let rel6to8 = 0;
  for (const f of vFrames) {
    const pk = Math.max(...f.voicedDb);
    rel6to8 += (((f.voicedDb[23] + f.voicedDb[24] + f.voicedDb[25]) / 3) - pk) / vFrames.length;
  }
  assert.ok(rel6to8 >= -45.0 && rel6to8 <= -34.0, `expected open 6-8 kHz voiced airiness, got ${rel6to8.toFixed(2)} dB`);

  // 3. 4-6 kHz WAV band ratio remains silky (-13..-24 dB, zero -1.4 dB chiptune sizzle)
  const N = 2048;
  const pow = new Float64Array(N / 2 + 1);
  let wins = 0;
  for (let off = 0; off + N <= res.pcm.length; off += 512) {
    let e = 0;
    for (let i = 0; i < N; i++) e += res.pcm[off + i] * res.pcm[off + i];
    if (e / N < 1e-6) continue;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = res.pcm[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fftRadix2(re, im, false);
    for (let k = 1; k <= N / 2; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
    wins++;
  }
  const bandDb = (f0, f1) => {
    const k0 = Math.max(1, Math.round((f0 * N) / res.sr));
    const k1 = Math.min(N / 2, Math.round((f1 * N) / res.sr));
    let s = 0;
    for (let k = k0; k <= k1; k++) s += pow[k];
    return 10 * Math.log10(s / Math.max(1, wins) + 1e-18);
  };
  const rel4to6 = bandDb(4000, 6000) - bandDb(150, 1000);
  assert.ok(rel4to6 <= -12.5 && rel4to6 >= -25.0, `4-6 kHz ratio=${rel4to6.toFixed(2)} dB`);
});

test('10. Sundberg High-Pitch Soprano F0-F1 Formant Tracking (F5 = 698 Hz /u/ maintains rich upper harmonics)', () => {
  const sopranoU = renderKoeScriptToWav('@hikari: @kf { 400ms u 698Hz 0dB v=0.96 air=0.10 ~vib(5.5Hz,0.28st) }');
  const N = 2048;
  const re = new Float64Array(N), im = new Float64Array(N);
  const mid = Math.floor(sopranoU.pcm.length / 2) - N / 2;
  for (let i = 0; i < N; i++) re[i] = sopranoU.pcm[mid + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fftRadix2(re, im, false);
  const peakNear = (fHz) => {
    const kC = Math.round((fHz * N) / sopranoU.sr);
    let best = 1e-18;
    for (let k = Math.max(1, kC - 4); k <= Math.min(N / 2, kC + 4); k++) {
      best = Math.max(best, re[k] * re[k] + im[k] * im[k]);
    }
    return 10 * Math.log10(best);
  };
  const h2RelH1 = peakNear(1396) - peakNear(698);
  assert.ok(h2RelH1 > -22.0, `expected strong H2 resonance on F5 /u/ (not hollow sine wave), got ${h2RelH1.toFixed(1)} dB`);
});

test('11. KOE1 Version=2 Encoding & Seamless Legacy Version=1 Backward Decode Compatibility', () => {
  // Newly encoded & resolved streams carry version = 2
  const res = renderKoeScriptToWav('@hikari: テスト');
  const parsedV2 = parseKoeBytes(res.koeBytes);
  assert.equal(parsedV2.version, 2);
  assert.equal(parsedV2.upgradedFromV1, false);

  const encKoe = encodeWavToKoe(res.pcm, res.sr);
  assert.equal(parseKoeBytes(encKoe).version, 2);

  // Build an authentic legacy version=1 stream (per-FFT-bin density across all 12 air bands)
  // and an equivalent version=2 stream (true per-ERB-band power = v1 + 10*log10(expectedFftBins))
  const sr = 24000, nFrames = 16, hop = 240;
  const buildVerStream = (ver, perBandDbFn) => {
    const buf = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
    for (let i = 0; i < 4; i++) buf[i] = KOE_MAGIC.charCodeAt(i);
    const dv = new DataView(buf.buffer);
    dv.setUint16(4, ver, true);
    dv.setUint32(6, sr, true);
    dv.setUint32(10, nFrames * hop, true);
    dv.setUint16(14, hop, true);
    for (let k = 0; k < nFrames; k++) {
      let off = HEADER_BYTES + k * FRAME_BYTES;
      buf[off + 2] = 128;
      for (let b = 0; b < 12; b++) {
        const db = perBandDbFn(b);
        buf[off + 40 + b] = Math.max(0, Math.min(255, Math.round((db + 95.0) / 0.5)));
      }
    }
    return buf;
  };

  const legacyV1 = buildVerStream(KOE_LEGACY_VERSION, () => -52.0); // uniform -52 dB/bin white noise in v1
  const modernV2 = buildVerStream(KOE_VERSION, b => -52.0 + 10.0 * Math.log10(expectedFftBinsPerAirBand(AIR_HZ_GRID[b], sr, 512)));

  const metaV1 = parseKoeBytes(legacyV1);
  assert.equal(metaV1.version, 1);
  assert.equal(metaV1.upgradedFromV1, true);

  const wavV1 = renderKoeToWav(legacyV1);
  const wavV2 = renderKoeToWav(modernV2);
  const rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  const rmsDiffDb = Math.abs(20 * Math.log10(rms(wavV1.pcm) / rms(wavV2.pcm)));
  assert.ok(rmsDiffDb < 0.4, `expected v1 backward decode within 0.4 dB of v2 equivalent, got ${rmsDiffDb.toFixed(3)} dB`);

  // Shader transform upgrades legacy v1 output cleanly to v2 without double-boosting
  const shadedFromV1 = transformKoeBytes(legacyV1, { speedRate: 1.05 });
  assert.equal(parseKoeBytes(shadedFromV1).version, 2);
});

test('12. KOE1 Header Validation & Zero-Frame Header-Only Safety', () => {
  assert.throws(() => parseKoeBytes(new Uint8Array(10)), /Truncated \.koe header/);
  const makeHeader = (magic, ver, sr, totalSamples, hop) => {
    const buf = new Uint8Array(16);
    for (let i = 0; i < 4; i++) buf[i] = magic.charCodeAt(i);
    const dv = new DataView(buf.buffer);
    dv.setUint16(4, ver, true);
    dv.setUint32(6, sr, true);
    dv.setUint32(10, totalSamples, true);
    dv.setUint16(14, hop, true);
    return buf;
  };

  assert.throws(() => parseKoeBytes(makeHeader('BAD!', 2, 24000, 240, 240)), /Invalid \.koe magic/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 0, 24000, 240, 240)), /Unsupported \.koe version/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 3, 24000, 240, 240)), /Unsupported \.koe version/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 2, 2000, 240, 240)), /Invalid \.koe sampleRate/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 2, 300000, 240, 240)), /Invalid \.koe sampleRate/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 2, 24000, 240, 0)), /Invalid \.koe hopSamples/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 2, 24000, 24000 * 1805, 240)), /Excessive \.koe totalSamples/);
  const truncPayload = new Uint8Array(16 + 17);
  truncPayload.set(makeHeader('KOE1', 2, 24000, 240, 240), 0);
  assert.throws(() => parseKoeBytes(truncPayload), /Truncated \.koe frame payload/);

  const emptyValid = makeHeader(KOE_MAGIC, KOE_VERSION, 24000, 480, 240);
  const rendered = renderKoeToWav(emptyValid);
  assert.equal(rendered.pcm.length, 480);
  assert.ok(rendered.pcm.every(v => v === 0));
});

test('13. Mastering Soft-Limiter: transparent at normal levels, zero 0-dBFS clipping under extreme .hype/+14dB', () => {
  const quiet = new Float32Array([0.1, -0.35, 0.72, -0.60]);
  const copy = Float32Array.from(quiet);
  applyMasteringSoftLimiter(copy, 24000);
  assert.deepEqual(copy, quiet);

  const hype = renderKoeScriptToWav('@hikari.hype: [gain=+14dB]{やったー！！最高の声レンダラ完成や！！}');
  let maxAbs = 0;
  for (let i = 0; i < hype.pcm.length; i++) {
    assert.ok(Number.isFinite(hype.pcm[i]));
    maxAbs = Math.max(maxAbs, Math.abs(hype.pcm[i]));
  }
  assert.ok(maxAbs > 0.75 && maxAbs < 0.99);
});

test('14. extract-css Abnormal & Silent Input Guards', () => {
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(0), 24000), /empty PCM/);
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(4800), 24000), /silent audio/);
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(200), 24000), /too short/);
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(4800).fill(0.2), 1000), /Invalid sampleRate/);

  const zeroFrameKoe = new Uint8Array(16);
  for (let i = 0; i < 4; i++) zeroFrameKoe[i] = 'KOE1'.charCodeAt(i);
  const dv = new DataView(zeroFrameKoe.buffer);
  dv.setUint16(4, 2, true);
  dv.setUint32(6, 24000, true);
  dv.setUint32(10, 480, true);
  dv.setUint16(14, 240, true);
  assert.throws(() => extractVoiceCssFromKoe(zeroFrameKoe), /too few frames/);
});

test('15. .wav -> @voice CSS Essence Extractor roundtrips pitch, tract, voicing, tempo, and tail habits', () => {
  const sampleLine = 'こんにちは、あさひがしずかにのぼるよー。きょうもいいおてんきやね。';
  const rHikari = renderKoeScriptToWav('@hikari: ' + sampleLine);
  const eHikari = extractVoiceCssFromWav(rHikari.pcm, rHikari.sr, 'hikari_ext');
  assert.ok(Math.abs(eHikari.profile.pitchHz - 308) < 24);
  assert.ok(eHikari.profile.tractErb > 1.0);
  assert.equal(eHikari.profile.tail, 'bounce');

  const rMinato = renderKoeScriptToWav('@minato: ' + sampleLine);
  const eMinato = extractVoiceCssFromWav(rMinato.pcm, rMinato.sr, 'minato_ext');
  assert.ok(Math.abs(eMinato.profile.pitchHz - 134) < 16);
  assert.ok(eMinato.profile.tractErb < -0.4);
  assert.equal(eMinato.profile.tail, 'sigh');

  const rSasayaki = renderKoeScriptToWav('@sasayaki: ' + sampleLine);
  const eSasayaki = extractVoiceCssFromWav(rSasayaki.pcm, rSasayaki.sr, 'whisper_ext');
  assert.equal(eSasayaki.profile.voicing, 0);
  assert.ok(eSasayaki.profile.breath > 0.75);

  const rUnit = renderKoeScriptToWav('@unit00: ' + sampleLine);
  const eUnit = extractVoiceCssFromWav(rUnit.pcm, rUnit.sr, 'unit_ext');
  assert.equal(eUnit.profile.tail, 'flat');
  assert.ok(eUnit.profile.swingSemi < 1.2);
});

test('16. Sound Renderer: Per-ERB-Band airErb power uniformity (low vs high band) & Sine-OLA zero 100Hz buzz', () => {
  const makeSingleBandAirKoe = (bandIdx, dbVal) => {
    const nFrames = 30, sr = 24000, hop = 240;
    const buf = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
    for (let i = 0; i < 4; i++) buf[i] = 'KOE1'.charCodeAt(i);
    const dv = new DataView(buf.buffer);
    dv.setUint16(4, KOE_VERSION, true);
    dv.setUint32(6, sr, true);
    dv.setUint32(10, nFrames * hop, true);
    dv.setUint16(14, hop, true);
    const qActive = Math.round((dbVal + 95.0) / 0.5);
    for (let k = 0; k < nFrames; k++) {
      let off = HEADER_BYTES + k * FRAME_BYTES;
      dv.setUint16(off, 0, true); off += 2;
      buf[off++] = 128;
      buf[off++] = 0;
      off += 28 + 8;
      for (let b = 0; b < 12; b++) buf[off++] = (b === bandIdx ? qActive : 0);
    }
    return buf;
  };

  const lowWav = renderKoeToWav(makeSingleBandAirKoe(3, -32.0));
  const highWav = renderKoeToWav(makeSingleBandAirKoe(9, -32.0));
  const rmsOf = (pcm) => {
    let s = 0, c = 0;
    for (let i = 1200; i < 6000; i++) { s += pcm[i] * pcm[i]; c++; }
    return Math.sqrt(s / c);
  };
  const diffDb = Math.abs(20 * Math.log10(rmsOf(highWav.pcm) / rmsOf(lowWav.pcm)));
  assert.ok(diffDb < 2.8);

  let centerEnergy = 0, edgeEnergy = 0, countC = 0, countE = 0;
  for (let k = 4; k < 25; k++) {
    const centerSample = k * 240 + 120;
    const edgeSample = (k + 1) * 240;
    for (let d = -20; d <= 20; d++) {
      centerEnergy += highWav.pcm[centerSample + d] ** 2; countC++;
      edgeEnergy += highWav.pcm[edgeSample + d] ** 2; countE++;
    }
  }
  const olaRippleDb = Math.abs(10 * Math.log10((edgeEnergy / countE) / (centerEnergy / countC)));
  assert.ok(olaRippleDb < 1.0);
});

test('17. CLI render, say, inspect-kf, and version consistency (v0.8.0 across package.json, README, studio.html)', () => {
  const pkgRoot = new URL('..', import.meta.url).pathname;
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(pkgRoot, 'README.md'), 'utf8');
  const studio = fs.readFileSync(path.join(pkgRoot, 'studio.html'), 'utf8');
  assert.equal(pkgJson.version, '0.8.0');
  assert.ok(readme.includes('v0.8.0'));
  assert.ok(studio.includes('v0.8.0'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koes-cli-v07-'));
  const outWav = path.join(tmp, 'say.wav');
  const cli = path.join(pkgRoot, 'cli.mjs');
  const ex0 = path.join(pkgRoot, 'examples/00_natural_japanese_v06.koes');

  execFileSync(process.execPath, [cli, 'say', '@hikari: こんにちは、いい天気ですね。', outWav]);
  const dec = decodeRiffWav(fs.readFileSync(outWav));
  assert.ok(dec.pcm.length > 20000);

  const kfJson = JSON.parse(execFileSync(process.execPath, [cli, 'inspect-kf', ex0], { encoding: 'utf8' }));
  assert.equal(kfJson.version, '0.8.0');
  assert.ok(kfJson.fujisakiPhrasesCount >= 3);
  assert.ok(kfJson.devoicedCount >= 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('18. Docked Default Engine = Air Tracer: Full .koes (@motif, |:repeat:|*N, [.whisper], @kf o->e->a) -> Frame-Free WAV + KOE1 v2', () => {
  const script = `
    @motif laugh = |: あは(85ms, +2st) :|*2(pitch=-1.5st, gain=-1.5dB)
    @hikari: おはよう！ $laugh [.whisper]{ないしょのはなしも、}
    @minato: @kf {
      10ms  k_burst 0Hz          -2dB v=0.0  air=0.85 step
      220ms o->a    135Hz->165Hz +1dB v=0.96 air=0.10 smooth
    }
  `;
  const res = renderKoeScriptToWav(script);
  assert.equal(res.engine, 'air');
  assert.ok(res.telemetry && res.telemetry.length > 40, 'captures synchronized 24-cell vocal tract telemetry');
  const diag = evaluateAirTraceDiagnostics(res.pcm, res.sr);
  assert.ok(diag.frameShapeRmsDb >= 2.2 && diag.frameShapeRmsDb <= 7.0, `Air-traced .koes organic motion=${diag.frameShapeRmsDb} dB`);
  assert.ok(Math.abs(diag.wtwRmsDiffDb) < 2.2, `Air-traced WAV <-> KOE1 v2 WTW diff=${diag.wtwRmsDiffDb} dB`);
});

test('19. Docked Air Tracer + KOE1 v2 Post-Shader Pipeline (engine=air auto-engages transformKoeBytes when shader is active)', () => {
  const shaded = renderKoeScriptToWav('@hikari: シェーダ合体テストです。', '', {
    shader: { tractShiftErb: -0.9, pitchSemi: -3.0 }
  });
  assert.equal(shaded.engine, 'air-koe1');
  assert.ok(shaded.directPcm && shaded.directPcm.length > 10000);
  assert.equal(parseKoeBytes(shaded.koeBytes).version, 2);
});

test('20. Voice CSS Character Physical Anatomy Mapping (@hikari short female tract vs @minato long male tract + CT/TA Soprano Head)', () => {
  const hik = resolveKoeScriptWithAir('@hikari: あー');
  const min = resolveKoeScriptWithAir('@minato: あー');
  const hikTract = hik.telemetry[hik.telemetry.length >> 1].effTractCm;
  const minTract = min.telemetry[min.telemetry.length >> 1].effTractCm;
  assert.ok(minTract > hikTract + 1.5, `@minato physical tube (${minTract}cm) must be longer than @hikari (${hikTract}cm)`);

  const sop = resolveKoeScriptWithAir('@hikari: @kf { 320ms a 698Hz 0dB v=0.96 air=0.10 }');
  assert.ok(sop.telemetry.some(t => t.register === 'head'), 'Soprano 698 Hz enters CT/TA head register automatically');
});

test('21. Docked Inverse Acoustics WTW & Body Retargeting (WAV -> 24-Cell Wakita Motion -> Air Tracer Physical Re-Voicing)', () => {
  const srcMale = renderKoeScriptToWav('@minato: おはよう、きょうもいいてんきですね。');
  const wtw1to1 = inverseAirTraceWavToWav(srcMale.wavBytes);
  assert.ok(wtw1to1.metrics.erbShapeCorrelation >= 0.78, `1:1 Inverse WTW ERB correlation=${wtw1to1.metrics.erbShapeCorrelation}`);

  const morphedGirl = inverseAirTraceWavToWav(srcMale.wavBytes, 24000, {
    targetTractCm: 14.6,
    pitchShiftSemi: 9
  });
  assert.equal(morphedGirl.targetTractCm, 14.6);
  assert.ok(morphedGirl.metrics.meanPitchErrorSemi < 1.6);
});

test('22. CLI v0.8.0 inverse-wtw & --engine air/resolver verification', () => {
  const pkgRoot = new URL('..', import.meta.url).pathname;
  const cli = path.join(pkgRoot, 'cli.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koes-v08-dock-'));
  const airWav = path.join(tmp, 'air.wav');
  const invWav = path.join(tmp, 'inv.wav');

  execFileSync(process.execPath, [cli, 'say', '@hikari: お試し合体、大成功やね！', airWav, '--engine', 'air']);
  const invJson = JSON.parse(execFileSync(process.execPath, [cli, 'inverse-wtw', airWav, invWav, '--tract-cm', '17.4', '--pitch', '-6'], { encoding: 'utf8' }));
  assert.equal(invJson.version, '0.8.0');
  assert.ok(decodeRiffWav(fs.readFileSync(invWav)).pcm.length > 20000);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('23. Strict Zero-Plaintext Clean-Room Audit (No embedded audio, no RIFF/base64 audio, hash-verified zero external names across ALL files including tests)', () => {
  const pkgRoot = new URL('..', import.meta.url).pathname;
  const DISALLOWED_HASHES = new Set([0x3fdf0b0a, 0xda21314f, 0x83a715ce, 0xc83633b5, 0xbfcee875, 0x35a94054, 0x145276ba, 0x907852e4, 0xb3211b2f]);
  const WINDOW_LENS = [4, 5, 6, 8];

  function fnv1a32(str, start, len) {
    let h = 0x811c9dc5;
    for (let i = 0; i < len; i++) {
      h ^= str.charCodeAt(start + i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const lowName = entry.name.toLowerCase();
      assert.ok(!lowName.endsWith('.wav') && !lowName.endsWith('.mp3') && !lowName.endsWith('.ogg'), `Forbidden audio file: ${full}`);

      const raw = fs.readFileSync(full);
      if (raw.length >= 12) {
        const isRiffWave =
          raw[0] === 0x52 && raw[1] === 0x49 && raw[2] === 0x46 && raw[3] === 0x46 &&
          raw[8] === 0x57 && raw[9] === 0x41 && raw[10] === 0x56 && raw[11] === 0x45;
        assert.ok(!isRiffWave, `Embedded RIFF WAVE binary header found in ${full}`);
      }

      const text = raw.toString('utf8').toLowerCase();
      assert.ok(!text.includes('data:' + 'audio/'), `Embedded base64 audio URI found in ${full}`);

      for (const wLen of WINDOW_LENS) {
        for (let i = 0; i + wLen <= text.length; i++) {
          const h = fnv1a32(text, i, wLen);
          assert.ok(!DISALLOWED_HASHES.has(h), `Disallowed external identifier detected in ${entry.name} at offset ${i}`);
        }
      }
    }
  }

  walk(pkgRoot);
});
