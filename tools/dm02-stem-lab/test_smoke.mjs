#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(SCRIPT_DIR, "../..");
const RUN_SCRIPT = path.join(SCRIPT_DIR, "run.mjs");
const EXTRACT_SCRIPT = path.join(SCRIPT_DIR, "extract.mjs");
const PINNED_FULL_SHA = "b5fe1dd1f590fd19f6e8c826d59591d56f94ea45821d6b84564264292720e8ec";

function makeMockCodec({ td = false, relVtInj = false }) {
  const unvSection = td
    ? `
    if (i >= 10 && i < 15) {
      for (let s = 0; s < hop; s++) {
        out[baseIdx + s] += stepAirChain(unvCh, unvGauss() * gInst * env);
      }
    } else if (i === 19) {
      for (let s = 0; s < 144; s++) {
        const tw = s >= 96 ? 0.5 + 0.5 * Math.cos((Math.PI * (s - 96)) / 48.0) : 1.0;
        if (baseIdx + s < totalSamples) {
          out[baseIdx + s] += stepAirChain(unvCh, 0.0) * tw;
        }
      }
    }`
    : `
    if (i >= 10 && i < 15) {
      const startOut = baseIdx;
      for (let s = 0; s < 120; s++) {
        const dst = startOut + s;
        fftRe[BURST_OFF + s] = 0.02 * Math.sin(0.21 * (s + i * 7));
        if (dst >= 0 && dst < totalSamples) out[dst] += fftRe[BURST_OFF + s] * HANN_BURST[s];
      }
      for (let s = 0; s < 240; s++) {
        const dst = startOut + s;
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * s) / 240);
        fftRe[s] = 0.015 * Math.cos(0.17 * (s + i * 11));
        if (dst >= 0 && dst < totalSamples) out[dst] += fftRe[s] * w;
      }
    }`;

  const vtCall = relVtInj
    ? "const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh + relVtInj);"
    : "const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh);";

  return `
export function parseDm02Bytes(buf) {
  if (!Buffer.isBuffer(buf)) throw new Error("DM02: invalid buffer");
  const rows = [];
  for (let i = 0; i < 20; i++) {
    rows.push({
      f0: i < 10 ? 280 : 0,
      driveDb: i < 15 ? -18 : -96,
      f1: 420,
      f2: i < 5 ? 3000 : 1800,
      f3: 3200,
      nasal: 0.0,
      constr: i >= 10 && i < 15 ? 0.62 : 0.05,
      place: i >= 10 && i < 15 ? 0.92 : 0.5,
    });
  }
  return { sr: 48000, hop: 480, rows };
}

function makeTractChain() { return { g: 1.0, y1: 0.0 }; }
function makeCloudChain() { return { g: 1.0, y1: 0.0 }; }
function updateTractChain(ch, f0, f1) { ch.g = 0.8 + 0.0001 * (f0 + f1); }
function stepTractChain(ch, x) { ch.y1 = 0.5 * ch.y1 + ch.g * x; return ch.y1; }
function stepAirChain(ch, x) { ch.y1 = 0.35 * ch.y1 + 0.7 * x; return ch.y1; }
function stepBiquad(bq, x) { bq.y1 = 0.2 * bq.y1 + x; return bq.y1; }

export function decodeDm02(buf, options = {}) {
  const { hop, rows } = parseDm02Bytes(buf);
  const sr = 48000;
  const nRows = rows.length;
  const totalSamples = nRows * hop;
  const out = new Float32Array(totalSamples);
  const vt = makeTractChain(sr);
  const cloudCh = makeCloudChain(sr);
  const airCh = makeCloudChain(sr);
  const unvCh = makeCloudChain(sr);
  const vFricBp1 = { y1: 0 };
  const vFricBp2 = { y1: 0 };
  const BURST_OFF = 0;
  const HANN_BURST = new Float64Array(120).fill(0.5);
  const fftRe = new Float64Array(480);
  let seed = (options.seed ?? 20260419) >>> 0;
  const gauss = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 0xffffffff) * 2 - 1; };
  const unvGauss = gauss;
  const gInst = 0.025;
  const env = 0.8;
  const dcR = 0.997;
  const invCloudPer = 1.0;
  const invCloudNoiRms = 1.0;
  const shimCur = 0.02;
  const perScale = 1.0;
  const cloudFlowMod = 1.0;
  const slowMod = 1.0;
  const cloudGain = 0.02;

  for (let i = 0; i < nRows; i++) {
    const baseIdx = i * hop;
    const r = rows[i];
    if (r.f0 > 0) {
      updateTractChain(vt, r.f0, r.f1);
      for (let s = 0; s < hop; s++) {
        const t = (baseIdx + s) / sr;
        const eLF = Math.sin(2 * Math.PI * r.f0 * t);
        const ePer = 0.08 * eLF;
        const nAsp = 0.004 * gauss();
        const nLo = 0.002 * gauss();
        const nExh = 0.001 * gauss();
        const relVtInj = 0.003 * Math.sin(2 * Math.PI * 950 * t);
        ${vtCall}
        const cloudExc =
          (-0.56 * eLF * (1.0 + shimCur) * perScale * invCloudPer +
            0.83 * gauss() * cloudFlowMod * slowMod * invCloudNoiRms) *
          cloudGain;
        const cloudOut = stepAirChain(cloudCh, cloudExc);
        const airOut = stepAirChain(airCh, 0.008 * gauss());
        const relOut = 0.002 * gauss();
        const vFricOut = 0.005 * gauss();
        out[baseIdx + s] += vtOut + cloudOut + airOut + relOut + vFricOut;
      }
    } else {
      for (let s = 0; s < hop; s++) {
        out[baseIdx + s] +=
          stepTractChain(vt, 0.0) +
          stepAirChain(cloudCh, 0.0) +
          stepAirChain(airCh, 0.0) +
          stepBiquad(vFricBp2, stepBiquad(vFricBp1, 0.0)) * 0.0;
      }
    }
    ${unvSection}
  }

  let dcX1 = 0, dcY1 = 0;
  for (let i = 0; i < totalSamples; i++) {
    const edge = 1.0;
    const wLow = 0.0005 * gauss();
    const gLow = 1.0;
    const roomAirY1 = 0.0003 * gauss();
    const gAir = 1.0;
    const x = out[i] + edge * (wLow * gLow + roomAirY1 * gAir);
    const y = x - dcX1 + dcR * dcY1;
    dcX1 = x;
    dcY1 = y;
    out[i] = y;
  }
  return out;
}
`;
}

const MOCK_RESOLVER = `
import { decodeDm02 } from "./dm02_body_codec.mjs";
export function synthesizeDemonDm02(text, options = {}) {
  const dm02 = Buffer.from("DM02MOCK" + String(text));
  const pcm = decodeDm02(dm02, options);
  return { dm02, pcm };
}
`;

const EXPECTED_WAVS = [
  "full.wav",
  "stem_vt_per.wav",
  "stem_vt_breath.wav",
  "stem_cloud_per.wav",
  "stem_cloud_noi.wav",
  "stem_air_noi.wav",
  "stem_vfric_rel.wav",
  "stem_unv.wav",
  "sep_curtain_vfric.wav",
  "sep_all_non_tract.wav",
  "minus_curtain_vfric.wav",
  "tract_only.wav",
];

async function gunzipToFloat32(gzB64) {
  const gzBytes = Uint8Array.from(Buffer.from(gzB64, "base64"));
  const ds = new DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  writer.write(gzBytes);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  const dv = new DataView(ab);
  const n = ab.byteLength >> 1;
  const f32 = new Float32Array(n);
  for (let i = 0; i < n; i++) f32[i] = dv.getInt16(i * 2, true) / 32768.0;
  return f32;
}

async function checkMixer(js, keys) {
  assert.ok(!js.includes("createWaveShaper("), "Play and save must use the same linear mix");
  assert.ok(js.includes("masterGainNode.gain.value = mixGain()"));
  assert.ok(js.includes("masterGainNode.gain.setTargetAtTime(mixGain()"));
  const a = js.indexOf("function effectiveOn(key)");
  const b = js.indexOf("function refreshNativeAudio()");
  assert.ok(a >= 0 && b > a);
  // Only the template's pure mixer functions. Never evaluate the payload.
  const mixer = Function("STEM_ORDER", "decodedStems", "enabled", "listenGain", `
    const N = 4, SR = 48000, EXPORT_GAIN = 1, soloed = {};
    ${js.slice(a, b)}
    const maxListenGain = sharedCeiling(decodedStems);
    return {gain: mixGain(), wav: makeWavBlob(), stats: computeMixStats()};
  `);
  const tracks = Object.fromEntries(keys.map(k => [k, new Float32Array(4)]));
  // At x2, crossing 0.9 used to make the saved waveform jump backwards.
  tracks[keys[0]].set([.44995, .45005, -.44995, -.45005]);
  const one = {[keys[0]]: true};
  const plain = mixer(keys, tracks, one, 2);
  const samples = Buffer.from(await plain.wav.arrayBuffer());
  assert.equal(plain.gain, 2);
  assert.ok(samples.readInt16LE(44) < samples.readInt16LE(46));
  assert.ok(samples.readInt16LE(48) > samples.readInt16LE(50));
  assert.equal(plain.stats.rmsDb, mixer(keys, tracks, one, .25).stats.rmsDb);
  // Cancellation in the full mix can conceal a peak in a subset.
  tracks[keys[1]].set([.8, -.8, .6, .7]);
  tracks[keys[2]].set([-.8, .8, -.6, -.7]);
  let gain, peak = 0;
  for (let mask = 0; mask < (1 << keys.length); ++mask) {
    const on = Object.fromEntries(keys.map((k, i) => [k, mask & (1 << i)]));
    const mix = mixer(keys, tracks, on, 2);
    gain ??= mix.gain;
    assert.equal(mix.gain, gain);
    const wav = Buffer.from(await mix.wav.arrayBuffer());
    for (let i = 0; i < 4; ++i) {
      const value = keys.reduce((v, k) => v + (on[k] ? tracks[k][i] : 0), 0) * gain;
      assert.ok(Math.abs(wav.readInt16LE(44 + 2*i) - value*32768) <= .50001);
      peak = Math.max(peak, Math.abs(value));
    }
  }
  assert.ok(Math.abs(peak - .999) < 1e-6);
}

async function verifyRunOutputs(dir, { expectUnv, expectRelVtInj, expectFullSha = null }) {
  for (const w of EXPECTED_WAVS) {
    assert.ok(fs.existsSync(path.join(dir, w)), `Missing WAV: ${w}`);
  }
  const payload = JSON.parse(fs.readFileSync(path.join(dir, "stems_payload.json"), "utf8"));
  assert.equal(payload.unvEngine, expectUnv);
  assert.equal(payload.hasRelVtInj, expectRelVtInj);
  assert.ok(payload.additiveCheck.maxRefErr <= 1e-7, `maxRefErr=${payload.additiveCheck.maxRefErr}`);
  assert.ok(payload.additiveCheck.maxAddErr < 1e-6, `maxAddErr=${payload.additiveCheck.maxAddErr}`);
  if (expectFullSha) {
    assert.equal(payload.fullSha256, expectFullSha, "full.wav SHA-256 mismatch");
  }

  const pngPath = path.join(dir, "stem_spectrogram.png");
  const pngSig = fs.readFileSync(pngPath).subarray(0, 8);
  assert.deepEqual(
    [...pngSig],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "Invalid PNG header"
  );

  const htmlPath = path.join(dir, "stem_lab.html");
  const html = fs.readFileSync(htmlPath, "utf8");
  const extScripts = [...html.matchAll(/<script\b[^>]*src\s*=\s*["'](https?:\/\/[^"']+)["'][^>]*>/gi)];
  assert.equal(extScripts.length, 0, `External script found: ${extScripts.map((m) => m[1]).join(", ")}`);

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, "Inline <script> not found");
  await checkMixer(scriptMatch[1], payload.stemOrder);
  const jsCheckPath = path.join(dir, "inline_check.js");
  fs.writeFileSync(jsCheckPath, scriptMatch[1], "utf8");
  execFileSync(process.execPath, ["--check", jsCheckPath], { stdio: "inherit" });

  const wav = fs.readFileSync(path.join(dir, "full.wav"));
  const n = payload.samples;
  const ref = new Float32Array(n);
  for (let i = 0; i < n; i++) ref[i] = wav.readInt16LE(44 + i * 2) / 32768.0;

  const sum = new Float64Array(n);
  for (const k of payload.stemOrder) {
    const arr = await gunzipToFloat32(payload.stems[k].gzB64);
    assert.equal(arr.length, n, `Stem ${k} length mismatch`);
    for (let i = 0; i < n; i++) sum[i] += arr[i];
  }
  let maxDiff = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(sum[i] - ref[i]);
    if (d > maxDiff) maxDiff = d;
  }
  const lsb = maxDiff * 32768;
  assert.ok(lsb <= 2.001, `gzip roundtrip error ${lsb.toFixed(2)} LSB > 2 LSB`);
  console.log(
    `  PASS ${path.basename(dir)}: unv=${payload.unvEngine}, relVtInj=${payload.hasRelVtInj}, addErr=${payload.additiveCheck.maxAddErr.toExponential(2)}, gzip=${lsb.toFixed(2)} LSB`
  );
}

function hasCommitCodec(commit) {
  try {
    execFileSync("git", ["-C", REPO, "cat-file", "-e", `${commit}:neon/dm01/dm02_body_codec.mjs`], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dm02-stem-lab-smoke-"));
try {
  console.log("[1/2] Synthetic standalone mock codecs (STFT OLA & continuous TD + relVtInj)...");
  const mockOlaDir = path.join(tmpRoot, "mock_ola_src");
  const mockOlaOut = path.join(tmpRoot, "mock_ola_out");
  fs.mkdirSync(mockOlaDir, { recursive: true });
  fs.writeFileSync(path.join(mockOlaDir, "dm02_body_codec.mjs"), makeMockCodec({ td: false, relVtInj: false }));
  fs.writeFileSync(path.join(mockOlaDir, "demon_dm02_resolver.mjs"), MOCK_RESOLVER);
  execFileSync(
    process.execPath,
    [RUN_SCRIPT, mockOlaOut, "--codec", path.join(mockOlaDir, "dm02_body_codec.mjs"), "--gain", "auto"],
    { stdio: "pipe" }
  );
  await verifyRunOutputs(mockOlaOut, { expectUnv: "stft_ola", expectRelVtInj: false });

  const mockTdDir = path.join(tmpRoot, "mock_td_src");
  const mockTdOut = path.join(tmpRoot, "mock_td_out");
  fs.mkdirSync(mockTdDir, { recursive: true });
  fs.writeFileSync(path.join(mockTdDir, "dm02_body_codec.mjs"), makeMockCodec({ td: true, relVtInj: true }));
  fs.writeFileSync(path.join(mockTdDir, "demon_dm02_resolver.mjs"), MOCK_RESOLVER);
  execFileSync(
    process.execPath,
    [RUN_SCRIPT, mockTdOut, "--codec", path.join(mockTdDir, "dm02_body_codec.mjs"), "--gain", "auto"],
    { stdio: "pipe" }
  );
  await verifyRunOutputs(mockTdOut, { expectUnv: "time_domain", expectRelVtInj: true });

  console.log("[2/2] Opportunistic real DM02 commits...");
  let checkedReal = 0;

  if (hasCommitCodec("8519dac")) {
    checkedReal++;
    const out8519 = path.join(tmpRoot, "real_8519dac");
    execFileSync(process.execPath, [RUN_SCRIPT, out8519, "--ref", "8519dac"], { stdio: "pipe" });
    await verifyRunOutputs(out8519, {
      expectUnv: "stft_ola",
      expectRelVtInj: false,
      expectFullSha: PINNED_FULL_SHA,
    });

    // Verify --dm02 raw Buffer roundtrip against 8519dac
    const dm02Path = path.join(tmpRoot, "score_8519.dm02");
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { execFileSync } from "node:child_process";
         import fs from "node:fs";
         const cod = execFileSync("git", ["-C", ${JSON.stringify(REPO)}, "show", "8519dac:neon/dm01/dm02_body_codec.mjs"], { maxBuffer: 16e6 }).toString("utf8");
         const res = execFileSync("git", ["-C", ${JSON.stringify(REPO)}, "show", "8519dac:neon/dm01/demon_dm02_resolver.mjs"], { maxBuffer: 16e6 }).toString("utf8");
         const codUrl = "data:text/javascript;base64," + Buffer.from(cod).toString("base64");
         const modRes = await import("data:text/javascript;base64," + Buffer.from(res.replaceAll("./dm02_body_codec.mjs", codUrl)).toString("base64"));
         const { dm02 } = modRes.synthesizeDemonDm02("ほしのひかり、すこしずつ、ちかづいてきたよ。", { seed: 20260419 });
         fs.writeFileSync(${JSON.stringify(dm02Path)}, dm02);`,
      ],
      { stdio: "pipe" }
    );
    const outDm02 = path.join(tmpRoot, "real_8519dac_dm02");
    execFileSync(process.execPath, [EXTRACT_SCRIPT, outDm02, "--ref", "8519dac", "--dm02", dm02Path], {
      stdio: "pipe",
    });
    const dm02Payload = JSON.parse(fs.readFileSync(path.join(outDm02, "stems_payload.json"), "utf8"));
    assert.equal(dm02Payload.fullSha256, PINNED_FULL_SHA, "--dm02 full.wav SHA-256 mismatch");
    assert.ok(dm02Payload.additiveCheck.maxAddErr < 1e-6);
    console.log(`  PASS real_8519dac_dm02: SHA match & addErr=${dm02Payload.additiveCheck.maxAddErr.toExponential(2)}`);
  } else {
    console.log("  SKIP 8519dac (not present locally)");
  }

  if (hasCommitCodec("bc13917")) {
    checkedReal++;
    const outBc = path.join(tmpRoot, "real_bc13917");
    execFileSync(process.execPath, [EXTRACT_SCRIPT, outBc, "--ref", "bc13917"], { stdio: "pipe" });
    const pBc = JSON.parse(fs.readFileSync(path.join(outBc, "stems_payload.json"), "utf8"));
    assert.equal(pBc.unvEngine, "stft_ola");
    assert.equal(pBc.hasRelVtInj, false);
    assert.ok(pBc.additiveCheck.maxRefErr <= 1e-7);
    assert.ok(pBc.additiveCheck.maxAddErr < 1e-6);
    console.log(
      `  PASS real_bc13917: unv=${pBc.unvEngine}, addErr=${pBc.additiveCheck.maxAddErr.toExponential(2)}`
    );
  } else {
    console.log("  SKIP bc13917 (not present locally)");
  }

  if (hasCommitCodec("9253889")) {
    checkedReal++;
    const out9253 = path.join(tmpRoot, "real_9253889");
    execFileSync(process.execPath, [RUN_SCRIPT, out9253, "--ref", "9253889"], { stdio: "pipe" });
    await verifyRunOutputs(out9253, { expectUnv: "time_domain", expectRelVtInj: true });
  } else {
    console.log("  SKIP 9253889 (not present locally)");
  }

  console.log(`\nALL SMOKE TESTS PASS (2 synthetic + ${checkedReal} real commit(s))`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
