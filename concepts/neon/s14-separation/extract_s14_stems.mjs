import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(SCRIPT_DIR, "../../..");

const PINNED_REF = "8519dac";
const PINNED_COMMIT = "8519daca9ea1b210b6d79d41be56f2f95d1f6e28";
const PINNED_CODEC_SHA256 = "89bf0ad4ee9e9cf06d75e560daf50ea961c0786fd6a3fb7515354a44184991ba";
const PINNED_RESOLVER_SHA256 = "fb17183f2c61d87258062d2b542403bf8d54bbcfd6fc5543a8a0531f95c40e33";
const PINNED_FULL_WAV_SHA256 = "b5fe1dd1f590fd19f6e8c826d59591d56f94ea45821d6b84564264292720e8ec";

const DEFAULT_LINE = "ほしのひかり、すこしずつ、ちかづいてきたよ。";
const DEFAULT_SEED = 20260419;
const SR = 48000;
const GAIN = 4.0;

function printUsageAndExit(msg) {
  if (msg) console.error(`Error: ${msg}`);
  console.error(
    "Usage: node concepts/neon/s14-separation/extract_s14_stems.mjs <out_dir> [--dm02 <path>] [--ref <git_ref>] [--seed <int>]"
  );
  process.exit(1);
}

function parseArgs(argv) {
  let outDir = null;
  let dm02Path = null;
  let ref = PINNED_REF;
  let seed = DEFAULT_SEED;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node concepts/neon/s14-separation/extract_s14_stems.mjs <out_dir> [--dm02 <path>] [--ref <git_ref>] [--seed <int>]"
      );
      process.exit(0);
    } else if (arg === "--dm02") {
      if (i + 1 >= argv.length) printUsageAndExit("--dm02 requires a file path");
      dm02Path = argv[++i];
    } else if (arg === "--ref") {
      if (i + 1 >= argv.length) printUsageAndExit("--ref requires a git ref");
      ref = argv[++i];
    } else if (arg === "--seed") {
      if (i + 1 >= argv.length) printUsageAndExit("--seed requires an integer");
      const raw = argv[++i];
      if (!/^-?\d+$/.test(raw)) printUsageAndExit(`Invalid --seed integer: ${raw}`);
      seed = Number.parseInt(raw, 10);
    } else if (arg.startsWith("-")) {
      printUsageAndExit(`Unknown option: ${arg}`);
    } else if (outDir === null) {
      outDir = arg;
    } else {
      printUsageAndExit(`Unexpected positional argument: ${arg}`);
    }
  }

  if (!outDir) printUsageAndExit("Missing required <out_dir> argument");
  return { outDir: path.resolve(outDir), dm02Path: dm02Path ? path.resolve(dm02Path) : null, ref, seed };
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function gitResolveCommit(ref) {
  return execFileSync("git", ["-C", REPO, "rev-parse", "--verify", `${ref}^{commit}`], {
    encoding: "utf8",
  }).trim();
}

function gitShow(commit, relPath) {
  return execFileSync("git", ["-C", REPO, "show", `${commit}:${relPath}`], { maxBuffer: 16e6 }).toString("utf8");
}

function verifyPinnedDigest(label, actual, expected) {
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${label}: expected ${expected}, got ${actual}`);
  }
  console.log(`SHA-256 OK: ${label} (${actual.slice(0, 12)}…)`);
}

function writeWavInt16(filePath, floatArr, gain = GAIN, sr = SR) {
  const n = floatArr.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, 4, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, 4, "ascii");
  buf.write("fmt ", 12, 4, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, 4, "ascii");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const q = Math.round(floatArr[i] * gain * 32767);
    if (Math.abs(q) > 32767) {
      throw new Error(`Clipping detected in ${path.basename(filePath)} at sample ${i}: ${q}`);
    }
    buf.writeInt16LE(q, 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
  return buf;
}

function gzipInt16Base64(floatArr, gain = GAIN) {
  const buf = Buffer.alloc(floatArr.length * 2);
  for (let i = 0; i < floatArr.length; i++) {
    const q = Math.round(floatArr[i] * gain * 32767);
    if (Math.abs(q) > 32767) throw new Error(`Clipping in gzip buffer at sample ${i}: ${q}`);
    buf.writeInt16LE(q, i * 2);
  }
  return gzipSync(buf, { level: 9 }).toString("base64");
}

function rmsDb(arr, a = 0, b = arr.length) {
  let s = 0;
  for (let i = a; i < b; i++) s += arr[i] * arr[i];
  return 10 * Math.log10(s / Math.max(1, b - a) + 1e-20);
}

function hp3kDb(arr, a = 0, b = arr.length) {
  const wc = Math.tan((Math.PI * 3000) / SR);
  const g = 1 / (1 + wc);
  const a1 = (wc - 1) * g;
  let x1 = 0, y1 = 0, x2 = 0, y2 = 0, s = 0;
  const start = Math.max(0, a - 200);
  for (let i = start; i < b; i++) {
    const x = arr[i];
    const u = g * (x - x1) - a1 * y1;
    x1 = x; y1 = u;
    const v = g * (u - x2) - a1 * y2;
    x2 = u; y2 = v;
    if (i >= a) s += v * v;
  }
  return 10 * Math.log10(s / Math.max(1, b - a) + 1e-20);
}

function peakAbs(arr) {
  let m = 0;
  for (let i = 0; i < arr.length; i++) {
    const a = Math.abs(arr[i]);
    if (a > m) m = a;
  }
  return m;
}

function addArrays(arrs) {
  const n = arrs[0].length;
  const out = new Float64Array(n);
  for (let k = 0; k < arrs.length; k++) {
    const a = arrs[k];
    for (let i = 0; i < n; i++) out[i] += a[i];
  }
  return out;
}

function mustReplace(src, target, repl, label) {
  if (!src.includes(target)) {
    throw new Error(`Instrumentation anchor not found: ${label}`);
  }
  return src.replace(target, repl);
}

const { outDir, dm02Path, ref, seed } = parseArgs(process.argv.slice(2));
fs.mkdirSync(outDir, { recursive: true });

const resolvedCommit = gitResolveCommit(ref);
const isPinnedCommit = resolvedCommit === PINNED_COMMIT;
const shortRef = isPinnedCommit ? PINNED_REF : resolvedCommit.slice(0, 7);

// Load pinned codec (and resolver unless --dm02 is supplied) read-only from Git
const codSrc = gitShow(resolvedCommit, "neon/dm01/dm02_body_codec.mjs");
if (isPinnedCommit) {
  verifyPinnedDigest("neon/dm01/dm02_body_codec.mjs", sha256(codSrc), PINNED_CODEC_SHA256);
}
const codUrl = "data:text/javascript;base64," + Buffer.from(codSrc).toString("base64");
const modCod = await import(codUrl);

let dm02;
let refPcm;
let lineLabel;

if (dm02Path) {
  dm02 = fs.readFileSync(dm02Path);
  refPcm = modCod.decodeDm02(dm02, { seed });
  lineLabel = `dm02:${path.basename(dm02Path)}`;
} else {
  const resSrc = gitShow(resolvedCommit, "neon/dm01/demon_dm02_resolver.mjs");
  if (isPinnedCommit) {
    verifyPinnedDigest("neon/dm01/demon_dm02_resolver.mjs", sha256(resSrc), PINNED_RESOLVER_SHA256);
  }
  const modRes = await import(
    "data:text/javascript;base64," + Buffer.from(resSrc.replace("./dm02_body_codec.mjs", codUrl)).toString("base64")
  );
  const syn = modRes.synthesizeDemonDm02(DEFAULT_LINE, { seed });
  dm02 = syn.dm02;
  refPcm = syn.pcm;
  lineLabel = DEFAULT_LINE;
}

const parsed = modCod.parseDm02Bytes(dm02);
const K = refPcm.length;
const rows = parsed.rows;
console.log(`Loaded ${shortRef} S14: "${lineLabel}" | nRows=${rows.length} | samples=${K} (${(K / SR).toFixed(2)} s) | seed=${seed}`);

// Instrument decodeDm02 into 7 exact orthogonal additive linear stems
// (vt_breath includes the -81.7 dB room floor)
let instCode = codSrc.replaceAll("export ", "");
instCode = mustReplace(
  instCode,
  "const out = new Float32Array(totalSamples);",
  `const out = new Float32Array(totalSamples);
  const sVtPer = new Float64Array(totalSamples);
  const sVtBreath = new Float64Array(totalSamples);
  const sCloudPer = new Float64Array(totalSamples);
  const sCloudNoi = new Float64Array(totalSamples);
  const sAirNoi = new Float64Array(totalSamples);
  const sVfricRel = new Float64Array(totalSamples);
  const sUnvOla = new Float64Array(totalSamples);
  const vtPerCh = makeTractChain(sr);
  const vtBrCh = makeTractChain(sr);
  const cldPerCh = makeCloudChain(sr);
  const cldNoiCh = makeCloudChain(sr);`,
  "stem buffers"
);
const updMatches = instCode.match(/updateTractChain\(vt, ([^;]+)\);/g);
if (!updMatches || updMatches.length < 1) throw new Error("updateTractChain(vt, ...) not found");
instCode = instCode.replaceAll(
  /updateTractChain\(vt, ([^;]+)\);/g,
  "$& updateTractChain(vtPerCh, $1); updateTractChain(vtBrCh, $1);"
);
instCode = mustReplace(
  instCode,
  "const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh);",
  `const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh);
        sVtPer[baseIdx + s] += stepTractChain(vtPerCh, ePer);
        sVtBreath[baseIdx + s] += stepTractChain(vtBrCh, nAsp + nLo + nExh);`,
  "vtOut split"
);
instCode = mustReplace(
  instCode,
  `        const cloudExc =
          (-0.52 * eLF * (1.0 + shimCur) * perScale * invCloudPer +
            0.86 * gauss() * cloudMod * slowMod * invCloudNoiRms) *
          cloudGain;
        const cloudOut = stepAirChain(cloudCh, cloudExc);`,
  `        const _cp = (-0.52 * eLF * (1.0 + shimCur) * perScale * invCloudPer) * cloudGain;
        const _cn = (0.86 * gauss() * cloudMod * slowMod * invCloudNoiRms) * cloudGain;
        const cloudOut = stepAirChain(cloudCh, _cp + _cn);
        sCloudPer[baseIdx + s] += stepAirChain(cldPerCh, _cp);
        sCloudNoi[baseIdx + s] += stepAirChain(cldNoiCh, _cn);`,
  "cloudOut split"
);
instCode = mustReplace(
  instCode,
  "out[baseIdx + s] += vtOut + cloudOut + airOut + relOut + vFricOut;",
  `out[baseIdx + s] += vtOut + cloudOut + airOut + relOut + vFricOut;
        sAirNoi[baseIdx + s] += airOut;
        sVfricRel[baseIdx + s] += relOut + vFricOut;`,
  "voiced sum"
);
instCode = mustReplace(
  instCode,
  `        out[baseIdx + s] +=
          stepTractChain(vt, 0.0) +
          stepAirChain(cloudCh, 0.0) +
          stepAirChain(airCh, 0.0) +
          stepBiquad(vFricBp2, stepBiquad(vFricBp1, 0.0)) * 0.0;`,
  `        const _a0 = stepAirChain(airCh, 0.0);
        out[baseIdx + s] +=
          stepTractChain(vt, 0.0) +
          stepAirChain(cloudCh, 0.0) +
          _a0 +
          stepBiquad(vFricBp2, stepBiquad(vFricBp1, 0.0)) * 0.0;
        sVtPer[baseIdx + s] += stepTractChain(vtPerCh, 0.0);
        sVtBreath[baseIdx + s] += stepTractChain(vtBrCh, 0.0);
        sCloudPer[baseIdx + s] += stepAirChain(cldPerCh, 0.0);
        sCloudNoi[baseIdx + s] += stepAirChain(cldNoiCh, 0.0);
        sAirNoi[baseIdx + s] += _a0;`,
  "ring-down split"
);
instCode = mustReplace(
  instCode,
  "if (dst >= 0 && dst < totalSamples) out[dst] += fftRe[BURST_OFF + s] * HANN_BURST[s];",
  "if (dst >= 0 && dst < totalSamples) { const _u = fftRe[BURST_OFF + s] * HANN_BURST[s]; out[dst] += _u; sUnvOla[dst] += _u; }",
  "unv burst"
);
instCode = mustReplace(
  instCode,
  "if (dst >= 0 && dst < totalSamples) out[dst] += fftRe[s] * w;",
  "if (dst >= 0 && dst < totalSamples) { const _u = fftRe[s] * w; out[dst] += _u; sUnvOla[dst] += _u; }",
  "unv body"
);
instCode = mustReplace(
  instCode,
  "const x = out[i] + edge * (wLow * gLow + roomAirY1 * gAir);",
  "const _fl = edge * (wLow * gLow + roomAirY1 * gAir); sVtBreath[i] += _fl; const x = out[i] + _fl;",
  "room floor into vt_breath"
);
instCode = mustReplace(
  instCode,
  "return out;\n}",
  `function applyDc(arr) {
    const o = new Float64Array(arr.length);
    let x1 = 0, y1 = 0;
    for (let i = 0; i < arr.length; i++) {
      const x = arr[i];
      const y = x - x1 + dcR * y1;
      x1 = x; y1 = y;
      o[i] = y;
    }
    return o;
  }
  return {
    out,
    stems: {
      vt_per: applyDc(sVtPer),
      vt_breath: applyDc(sVtBreath),
      cloud_per: applyDc(sCloudPer),
      cloud_noi: applyDc(sCloudNoi),
      air_noi: applyDc(sAirNoi),
      vfric_rel: applyDc(sVfricRel),
      unv_ola: applyDc(sUnvOla),
    },
  };
}`,
  "dc block return"
);

const { out: fullOut, stems } = Function("dm02", "seed", instCode + "\nreturn decodeDm02(dm02,{seed});")(dm02, seed);

// Verify exact match against untouched codec output and exact additive identity
const stemOrder = ["vt_per", "vt_breath", "cloud_per", "cloud_noi", "air_noi", "vfric_rel", "unv_ola"];
let maxRefErr = 0;
let maxAddErr = 0;
let addSqErr = 0;
for (let i = 0; i < K; i++) {
  const er = Math.abs(fullOut[i] - refPcm[i]);
  if (er > maxRefErr) maxRefErr = er;
  let sum = 0;
  for (const key of stemOrder) sum += stems[key][i];
  const ea = Math.abs(sum - refPcm[i]);
  if (ea > maxAddErr) maxAddErr = ea;
  addSqErr += ea * ea;
}
const addRmsErr = Math.sqrt(addSqErr / K);
console.log(`REF CHECK: max|instFull - refPcm| = ${maxRefErr.toExponential(3)}`);
console.log(`ADDITIVE CHECK: max|sum(7 stems) - S14| = ${maxAddErr.toExponential(3)}, rmsErr = ${addRmsErr.toExponential(3)}`);
if (maxRefErr > 1e-7 || maxAddErr >= 1e-6) {
  throw new Error(`Additive invariant failed: refErr=${maxRefErr}, addErr=${maxAddErr}`);
}

// Detect phoneme segment markers directly from parseDm02Bytes(dm02).rows
function findRuns(pred) {
  const out = [];
  for (let i = 0; i < rows.length; ) {
    if (!pred(rows[i], i)) { i++; continue; }
    let j = i + 1;
    while (j < rows.length && pred(rows[j], j)) j++;
    out.push({ startMs: i * 10, endMs: j * 10, frames: j - i, f2Mid: rows[Math.floor((i + j) / 2)].f2 });
    i = j;
  }
  return out;
}
const sRuns = findRuns((r) => r.f0 === 0 && r.driveDb > -72 && r.constr >= 0.55 && r.constr < 0.70 && r.place >= 0.88);
const affRuns = findRuns((r) => r.f0 === 0 && r.driveDb > -72 && r.constr >= 0.70 && r.constr < 0.90 && r.place >= 0.70);
const vfRuns = findRuns((r) => r.f0 > 0 && r.constr >= 0.45 && r.place >= 0.80);
const vRuns = findRuns((r) => r.f0 > 0 && r.constr < 0.20 && r.nasal < 0.20 && r.f2 >= 2800 && r.f1 <= 520);

console.log("Detected /s/ runs:", sRuns);
console.log("Detected affricate (/ch, ts/) runs:", affRuns);
console.log("Detected voiced fricative (/z/) runs:", vfRuns);
console.log("Detected bright /i/ runs:", vRuns);

const suMark = sRuns.find((r) => r.startMs >= 1000) || sRuns[0];
const zuMark = vfRuns[0];
const tsuMark = affRuns.length >= 2 ? affRuns[0] : null;
const chiMark = affRuns[affRuns.length - 1];
const dzuMark = vfRuns[vfRuns.length - 1];
const iAfterDzu = dzuMark
  ? vRuns.find((r) => r.startMs >= dzuMark.endMs - 20) || vRuns[vRuns.length - 1]
  : vRuns[vRuns.length - 1];

const markers = [
  suMark ? { id: "s", label: "す /s/", startMs: suMark.startMs, endMs: suMark.endMs } : null,
  zuMark ? { id: "z1", label: "ず /z/", startMs: zuMark.startMs, endMs: zuMark.endMs } : null,
  tsuMark ? { id: "ts", label: "つ /ts/", startMs: tsuMark.startMs, endMs: tsuMark.endMs } : null,
  chiMark ? { id: "ch", label: "ち /ch/", startMs: chiMark.startMs, endMs: chiMark.endMs } : null,
  dzuMark ? { id: "z2", label: "づ /z/", startMs: dzuMark.startMs, endMs: dzuMark.endMs } : null,
  iAfterDzu ? { id: "i", label: "づいて・い /i/", startMs: iAfterDzu.startMs, endMs: iAfterDzu.endMs } : null,
].filter(Boolean);
console.log("Selected markers:", markers);

// Write all individual WAVs and separated mixes at 4x gain
const fullWavBuf = writeWavInt16(path.join(outDir, "s14_full.wav"), refPcm, GAIN);
const fullSha = sha256(fullWavBuf);
if (isPinnedCommit && !dm02Path && seed === DEFAULT_SEED) {
  verifyPinnedDigest("s14_full.wav (4x gain)", fullSha, PINNED_FULL_WAV_SHA256);
}
const fullRmsDb = rmsDb(refPcm);
const fullHp3Db = hp3kDb(refPcm);

for (const key of stemOrder) {
  writeWavInt16(path.join(outDir, `stem_${key}.wav`), stems[key], GAIN);
}
const sepCurtainVfric = addArrays([stems.cloud_noi, stems.air_noi, stems.vfric_rel]);
const sepAllNonTract = addArrays([stems.cloud_noi, stems.air_noi, stems.vfric_rel, stems.unv_ola]);
const minusCurtainVfric = addArrays([stems.vt_per, stems.vt_breath, stems.cloud_per, stems.unv_ola]);
const tractOnly = addArrays([stems.vt_per, stems.vt_breath]);

writeWavInt16(path.join(outDir, "sep_curtain_vfric.wav"), sepCurtainVfric, GAIN);
writeWavInt16(path.join(outDir, "sep_all_non_tract.wav"), sepAllNonTract, GAIN);
writeWavInt16(path.join(outDir, "s14_minus_curtain_vfric.wav"), minusCurtainVfric, GAIN);
writeWavInt16(path.join(outDir, "s14_tract_only.wav"), tractOnly, GAIN);

const stemMeta = {
  vt_per: {
    label: "vt_per",
    ja: "純周期声道（声門 LF → 声道）",
    desc: "ef66ced の 🍎/🦍 と同位置。倍音のみの声本体。",
    group: "core",
  },
  vt_breath: {
    label: "vt_breath",
    ja: "声道内ブレス＆室温フロア",
    desc: "気息 nAsp + 低域息 nLo + 句末吐息 nExh を声道通過 + -81.7 dB 室温フロア。",
    group: "core",
  },
  cloud_per: {
    label: "cloud_per",
    ja: "5.3–6.3k 周期クラウド",
    desc: "makeCloudChain 内の声門周期成分（-0.52·eLF）。",
    group: "core",
  },
  cloud_noi: {
    label: "cloud_noi",
    ja: "5.3–6.3k ノイズ幕（+palLift）",
    desc: "makeCloudChain 内の白色雑音成分（+0.86·gauss）。/i/ では palLift +5.5 dB。",
    group: "noise",
  },
  air_noi: {
    label: "air_noi",
    ja: "9.0–10.9k エア雑音幕",
    desc: "makeHiAirChain（6次HPF→LP4）の前方エア白色雑音。",
    group: "noise",
  },
  vfric_rel: {
    label: "vfric_rel",
    ja: "有声摩擦「ず・づ」＆パフ",
    desc: "vFricOut（/z, j, d/ の 3–5.2 kHz 雑音）+ relOut（リリース破裂パフ）。",
    group: "noise",
  },
  unv_ola: {
    label: "unv_ola",
    ja: "無声子音 100Hz STFT OLA",
    desc: "Pass 3C の 100 Hz ランダム位相 STFT OLA（/h, s, sh, ch, k, t, p, br/）。",
    group: "unv",
  },
};

const stemsOut = {};
let totalGzBytes = 0;
for (const key of stemOrder) {
  const arr = stems[key];
  const gzB64 = gzipInt16Base64(arr, GAIN);
  const gzBytes = Buffer.from(gzB64, "base64").length;
  totalGzBytes += gzBytes;
  const rDb = rmsDb(arr);
  const hDb = hp3kDb(arr);
  const pk = peakAbs(arr);
  stemsOut[key] = {
    ...stemMeta[key],
    rmsDb: Number(rDb.toFixed(2)),
    hp3kDb: Number(hDb.toFixed(2)),
    peak: Number(pk.toFixed(5)),
    rmsDb4x: Number((rDb + 20 * Math.log10(GAIN)).toFixed(2)),
    hp3kDb4x: Number((hDb + 20 * Math.log10(GAIN)).toFixed(2)),
    gzBytes,
    gzB64,
  };
  console.log(
    `  ${key.padEnd(10)} | rms=${rDb.toFixed(1)} dB | >3k=${hDb.toFixed(1)} dB | peak=${pk.toFixed(4)} | gz=${(gzBytes / 1024).toFixed(1)} KB`
  );
}

console.log(`Total 7 stems gz: ${(totalGzBytes / 1024).toFixed(1)} KB (b64=${((totalGzBytes * 4) / 3 / 1024).toFixed(1)} KB)`);
console.log(
  `Mixed checks: curtain+vfric=${rmsDb(sepCurtainVfric).toFixed(1)} (>3k=${hp3kDb(sepCurtainVfric).toFixed(1)}) | all_non_tract=${rmsDb(sepAllNonTract).toFixed(1)} (>3k=${hp3kDb(sepAllNonTract).toFixed(1)}) | minus_curtain=${rmsDb(minusCurtainVfric).toFixed(1)} (>3k=${hp3kDb(minusCurtainVfric).toFixed(1)})`
);

const payload = {
  refCommit: shortRef,
  resolvedCommit,
  dm02Source: dm02Path ? path.basename(dm02Path) : null,
  line: lineLabel,
  seed,
  sampleRate: SR,
  samples: K,
  durationSec: Number((K / SR).toFixed(4)),
  exportGain: GAIN,
  s14FullSha256: fullSha,
  s14FullRmsDb: Number(fullRmsDb.toFixed(2)),
  s14FullHp3kDb: Number(fullHp3Db.toFixed(2)),
  s14FullPeak: Number(peakAbs(refPcm).toFixed(5)),
  additiveCheck: {
    maxRefErr,
    maxAddErr,
    rmsAddErr: addRmsErr,
  },
  mixStats: {
    sep_curtain_vfric: { rmsDb: Number(rmsDb(sepCurtainVfric).toFixed(2)), hp3kDb: Number(hp3kDb(sepCurtainVfric).toFixed(2)) },
    sep_all_non_tract: { rmsDb: Number(rmsDb(sepAllNonTract).toFixed(2)), hp3kDb: Number(hp3kDb(sepAllNonTract).toFixed(2)) },
    s14_minus_curtain_vfric: { rmsDb: Number(rmsDb(minusCurtainVfric).toFixed(2)), hp3kDb: Number(hp3kDb(minusCurtainVfric).toFixed(2)) },
    s14_tract_only: { rmsDb: Number(rmsDb(tractOnly).toFixed(2)), hp3kDb: Number(hp3kDb(tractOnly).toFixed(2)) },
  },
  markers,
  stemOrder,
  stems: stemsOut,
};

fs.writeFileSync(path.join(outDir, "stems_payload.json"), JSON.stringify(payload));
console.log(`Wrote stems_payload.json (${(fs.statSync(path.join(outDir, "stems_payload.json")).size / 1024).toFixed(1)} KB)`);
console.log(`s14_full.wav SHA-256: ${fullSha}`);
