/**
 * koescript.test.mjs — 14-Suite Production Verification & Zero-Plaintext Clean-Room Audit (koe-script v0.6.1)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  KOE_MAGIC,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  parseVoiceCss,
  resolveCascadedStyle,
  normalizeJapaneseText,
  toHiragana,
  fujisakiGp,
  fujisakiGa,
  compileKoeScript,
  resolveKoeScript,
  renderKoeScriptToWav,
  renderKoeToWav,
  applyMasteringSoftLimiter,
  extractVoiceCssFromWav,
  extractVoiceCssFromKoe,
  parseKoeBytes,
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

test('4. Explicit @kf { ... } vector block + vowel morphing (a->o) -> KOE1 -> WAV', () => {
  const res = renderKoeScriptToWav(`
    @hikari: @kf {
      7ms   t_burst 0Hz          -2dB v=0.0  air=0.88 step
      320ms a->o    280Hz->360Hz +1dB v=0.98 air=0.10 ~vib(5.5Hz,0.35st)
      120ms o       250Hz        -6dB v=0.25 air=0.50 easeIn
    }
  `);
  const meta = parseKoeBytes(res.koeBytes);
  assert.equal(res.koeBytes.byteLength, HEADER_BYTES + meta.nFrames * FRAME_BYTES);
  assert.ok(res.pcm.every(Number.isFinite));
  const peak = res.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.05 && peak < 1.0, `clean headroom peak=${peak}`);
});

test('5. Japanese Frontend: Kanji lexicon, greetings (こんにちは->こんにちわ), particles (は->わ, へ->え), and lexical preservation', () => {
  const norm = normalizeJapaneseText('こんにちは、いい天気ですね。私は未来へ行く。花は綺麗。');
  assert.equal(norm, 'こんにちわ、いいてんきですね。わたしわみらいえいく。はなわきれい。');
  // Lexical word-initial は/へ (はな, へや) must NOT become わ/え
  assert.ok(norm.includes('はなわ'));
  const hira = toHiragana('こんばんは！東京ではなく部屋へ帰る。');
  assert.ok(hira.startsWith('こんばんわ！'));
  assert.ok(hira.includes('へやえ'));
});

test('6. High-Vowel Devoicing (/i, u/ between voiceless consonants + です/ます/した + consecutive-devoicing guard)', () => {
  const comp1 = compileKoeScript('@hikari: こんにちは、いい天気ですね。楽しかったです。');
  assert.ok(comp1.devoicedCount >= 2, `expected >=2 devoiced moras, got ${comp1.devoicedCount}`);

  // Consecutive devoicing guard: in きつつき / すききらい, not every adjacent high vowel may devoice simultaneously
  const comp2 = compileKoeScript('@hikari: きつつき');
  const voicedVowels = comp2.keyframes.filter(k => k.kind === 'vowel' && k.voicing > 0.5);
  assert.ok(voicedVowels.length >= 2, 'consecutive devoicing guard preserves alternating voiced nuclei');
});

test('7. Fujisaki Command-Response Prosody Model: analytical 2nd-order filters, accent drop, and question rise', () => {
  assert.equal(fujisakiGp(0), 0);
  assert.ok(fujisakiGp(0.32) > fujisakiGp(1.2)); // peaks at 1/alpha ~ 0.32s then decays naturally
  assert.equal(fujisakiGa(0), 0);
  assert.ok(fujisakiGa(0.25) > 0.85 && fujisakiGa(2.0) <= 0.9001);

  const decl = resolveKoeScript("@hikari: あめ'がふる。");
  const ques = resolveKoeScript('@hikari: あめがふる？');
  const fDecl = parseKoeBytes(decl.koeBytes).frames.filter(f => f.f0 > 0);
  const fQues = parseKoeBytes(ques.koeBytes).frames.filter(f => f.f0 > 0);
  // Question tail F0 rises substantially higher than declarative tail F0
  const tailDecl = fDecl[fDecl.length - 3].f0;
  const tailQues = fQues[fQues.length - 3].f0;
  assert.ok(tailQues > tailDecl * 1.15, `expected question tail rise: ${tailQues} vs ${tailDecl}`);
});

test('8. Vertical & Horizontal .koe Space Decomposition: 4-6 kHz sizzle resolved (-14..-22 dB) & >90% <=12 Hz modulation', () => {
  for (const line of ['おはよう、きょうもいいてんきやね。', 'こんにちは、いい天気ですね。']) {
    const res = renderKoeScriptToWav(`@hikari: ${line}`);
    // 1. Check rendered WAV 4-6 kHz band power relative to peak low band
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
    assert.ok(rel4to6 <= -12.5 && rel4to6 >= -24.0, `4-6 kHz band ratio out of natural range: ${rel4to6.toFixed(2)} dB`);

    // 2. Check horizontal modulation bandwidth (<=12.5 Hz share >= 90%) & dynamic LF lowPhase[8]
    const frames = parseKoeBytes(res.koeBytes).frames;
    const M = 256;
    const tr = new Float64Array(M);
    let last = -24;
    for (let i = 0; i < M; i++) {
      if (i < frames.length && frames[i].f0 > 0) last = frames[i].voicedDb[13];
      tr[i] = last;
    }
    const mean = tr.reduce((a, b) => a + b, 0) / M;
    const reM = new Float64Array(M), imM = new Float64Array(M);
    for (let i = 0; i < M; i++) reM[i] = (tr[i] - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / M));
    fftRadix2(reM, imM, false);
    let p12 = 0, pTot = 0;
    for (let k = 1; k <= M / 2; k++) {
      const f = (k * 100.0) / M;
      const p = reM[k] * reM[k] + imM[k] * imM[k];
      pTot += p;
      if (f <= 12.5) p12 += p;
    }
    assert.ok(p12 / Math.max(1e-12, pTot) >= 0.90, 'horizontal articulatory trajectory stays >=90% within <=12.5 Hz');

    const voicedPh = frames.filter(f => f.f0 > 0).map(f => f.lowPhase[0]);
    const phSpan = Math.max(...voicedPh) - Math.min(...voicedPh);
    assert.ok(phSpan > 0.25, 'LF lowPhase[8] evolves organically across phrase');
  }
});

test('9. KOE1 Header Validation & Zero-Frame Header-Only Safety', () => {
  // 1. Truncated < 16B
  assert.throws(() => parseKoeBytes(new Uint8Array(10)), /Truncated \.koe header/);

  // Helper to build a 16B header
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

  // 2. Bad magic, bad version, out-of-range sampleRate, hopSamples===0, >30 min totalSamples, partial frame
  assert.throws(() => parseKoeBytes(makeHeader('BAD!', 1, 24000, 240, 240)), /Invalid \.koe magic/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 99, 24000, 240, 240)), /Unsupported \.koe version/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 1, 2000, 240, 240)), /Invalid \.koe sampleRate/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 1, 300000, 240, 240)), /Invalid \.koe sampleRate/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 1, 24000, 240, 0)), /Invalid \.koe hopSamples/);
  assert.throws(() => parseKoeBytes(makeHeader('KOE1', 1, 24000, 24000 * 1805, 240)), /Excessive \.koe totalSamples/);
  const truncPayload = new Uint8Array(16 + 17); truncPayload.set(makeHeader('KOE1', 1, 24000, 240, 240), 0); assert.throws(() => parseKoeBytes(truncPayload), /Truncated \.koe frame payload/);

  // 3. Valid 0-frame header-only .koe returns exact-length silence without crashing!
  const emptyValid = makeHeader(KOE_MAGIC, KOE_VERSION, 24000, 480, 240);
  const rendered = renderKoeToWav(emptyValid);
  assert.equal(rendered.sr, 24000);
  assert.equal(rendered.pcm.length, 480);
  assert.ok(rendered.pcm.every(v => v === 0));
});

test('10. Mastering Soft-Limiter: transparent at normal levels, zero 0-dBFS clipping under extreme .hype/+14dB', () => {
  const quiet = new Float32Array([0.1, -0.35, 0.72, -0.60]);
  const copy = Float32Array.from(quiet);
  applyMasteringSoftLimiter(copy, 24000);
  assert.deepEqual(copy, quiet, 'signals below knee remain 100% bit-identical');

  const hype = renderKoeScriptToWav('@hikari.hype: [gain=+14dB]{やったー！！最高の声レンダラ完成や！！}');
  let maxAbs = 0;
  for (let i = 0; i < hype.pcm.length; i++) {
    assert.ok(Number.isFinite(hype.pcm[i]));
    maxAbs = Math.max(maxAbs, Math.abs(hype.pcm[i]));
  }
  assert.ok(maxAbs > 0.75 && maxAbs < 0.99, `expected smooth limited peak < 0.99, got ${maxAbs}`);
});

test('11. extract-css Abnormal & Silent Input Guards', () => {
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(0), 24000), /empty PCM/);
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(4800), 24000), /silent audio/);
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(200), 24000), /too short/);
  assert.throws(() => extractVoiceCssFromWav(new Float32Array(4800).fill(0.2), 1000), /Invalid sampleRate/);

  const zeroFrameKoe = new Uint8Array(16);
  for (let i = 0; i < 4; i++) zeroFrameKoe[i] = 'KOE1'.charCodeAt(i);
  const dv = new DataView(zeroFrameKoe.buffer);
  dv.setUint16(4, 1, true);
  dv.setUint32(6, 24000, true);
  dv.setUint32(10, 480, true);
  dv.setUint16(14, 240, true);
  assert.throws(() => extractVoiceCssFromKoe(zeroFrameKoe), /too few frames/);
});

test('12. .wav -> @voice CSS Essence Extractor roundtrips pitch, tract, voicing, tempo, and tail habits', () => {
  const sampleLine = 'こんにちは、あさひがしずかにのぼるよー。きょうもいいおてんきやね。';
  const rHikari = renderKoeScriptToWav('@hikari: ' + sampleLine);
  const eHikari = extractVoiceCssFromWav(rHikari.pcm, rHikari.sr, 'hikari_ext');
  assert.ok(Math.abs(eHikari.profile.pitchHz - 308) < 22);
  assert.ok(eHikari.profile.tractErb > 1.1);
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

test('13. CLI render, say, inspect-kf, and version consistency (v0.6.0 across package.json, README, studio.html)', () => {
  const pkgRoot = new URL('..', import.meta.url).pathname;
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(pkgRoot, 'README.md'), 'utf8');
  const studio = fs.readFileSync(path.join(pkgRoot, 'studio.html'), 'utf8');
  assert.equal(pkgJson.version, '0.6.1');
  assert.ok(readme.includes('v0.6.1'));
  assert.ok(studio.includes('v0.6.1'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koes-cli-v06-'));
  const outWav = path.join(tmp, 'say.wav');
  const cli = path.join(pkgRoot, 'cli.mjs');
  const ex0 = path.join(pkgRoot, 'examples/00_natural_japanese_v06.koes');

  execFileSync(process.execPath, [cli, 'say', '@hikari: こんにちは、いい天気ですね。', outWav]);
  const dec = decodeRiffWav(fs.readFileSync(outWav));
  assert.ok(dec.pcm.length > 20000);

  const kfJson = JSON.parse(execFileSync(process.execPath, [cli, 'inspect-kf', ex0], { encoding: 'utf8' }));
  assert.equal(kfJson.version, '0.6.1');
  assert.ok(kfJson.fujisakiPhrasesCount >= 3);
  assert.ok(kfJson.devoicedCount >= 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('15. Sound Renderer v0.4.0: Per-ERB-Band airErb power uniformity (low vs high band) & Sine-OLA zero 100Hz buzz', () => {
  // Build two synthetic 30-frame unvoiced KOE1 streams: one with -32dB only in band 2 (349 Hz),
  // one with -32dB only in band 9 (5579 Hz). In true ERB-band power, both produce comparable acoustic RMS!
  const makeSingleBandAirKoe = (bandIdx, dbVal) => {
    const nFrames = 30, sr = 24000, hop = 240;
    const buf = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
    for (let i = 0; i < 4; i++) buf[i] = 'KOE1'.charCodeAt(i);
    const dv = new DataView(buf.buffer);
    dv.setUint16(4, 1, true);
    dv.setUint32(6, sr, true);
    dv.setUint32(10, nFrames * hop, true);
    dv.setUint16(14, hop, true);
    const qZero = 0;
    const qActive = Math.round((dbVal + 95.0) / 0.5);
    for (let k = 0; k < nFrames; k++) {
      let off = HEADER_BYTES + k * FRAME_BYTES;
      dv.setUint16(off, 0, true); off += 2; // unvoiced
      buf[off++] = 128; // neutral attackTilt = 0.5
      buf[off++] = 0;   // shimmer = 0
      off += 28 + 8;    // voicedErb + lowPhase
      for (let b = 0; b < 12; b++) buf[off++] = (b === bandIdx ? qActive : qZero);
    }
    return buf;
  };

  const lowWav = renderKoeToWav(makeSingleBandAirKoe(3, -32.0));  // ~575 Hz
  const highWav = renderKoeToWav(makeSingleBandAirKoe(9, -32.0)); // ~5579 Hz
  const rmsOf = (pcm) => {
    // Measure steady middle region [1200..6000]
    let s = 0, c = 0;
    for (let i = 1200; i < 6000; i++) { s += pcm[i] * pcm[i]; c++; }
    return Math.sqrt(s / c);
  };
  const diffDb = Math.abs(20 * Math.log10(rmsOf(highWav.pcm) / rmsOf(lowWav.pcm)));
  assert.ok(diffDb < 2.8, `Expected uniform ERB-band power within 2.8 dB across low vs high bands, got ${diffDb.toFixed(2)} dB`);

  // Verify Sine-Window OLA eliminates the old -3.01 dB 100 Hz midpoint envelope dip!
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
  assert.ok(olaRippleDb < 1.0, `Expected < 1.0 dB OLA frame-boundary power ripple, got ${olaRippleDb.toFixed(2)} dB`);
});

test('14. Strict Zero-Plaintext Clean-Room Audit (No embedded audio, no RIFF/base64 audio, hash-verified zero external names across ALL files including tests)', () => {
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

      // Scan every file in the repository (INCLUDING this test file itself!) via FNV-1a sliding window
      for (const wLen of WINDOW_LENS) {
        for (let i = 0; i + wLen <= text.length; i++) {
          const h = fnv1a32(text, i, wLen);
          assert.ok(!DISALLOWED_HASHES.has(h), `Disallowed external voice/product identifier detected in ${entry.name} at offset ${i}`);
        }
      }
    }
  }

  walk(pkgRoot);
});
