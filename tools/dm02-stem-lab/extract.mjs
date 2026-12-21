#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(SCRIPT_DIR, "../..");

const PINNED_REF = "8519dac";
const PINNED_COMMIT = "8519daca9ea1b210b6d79d41be56f2f95d1f6e28";
const PINNED_CODEC_SHA256 = "89bf0ad4ee9e9cf06d75e560daf50ea961c0786fd6a3fb7515354a44184991ba";
const PINNED_RESOLVER_SHA256 = "fb17183f2c61d87258062d2b542403bf8d54bbcfd6fc5543a8a0531f95c40e33";
const PINNED_FULL_WAV_SHA256 = "b5fe1dd1f590fd19f6e8c826d59591d56f94ea45821d6b84564264292720e8ec";

const DEFAULT_LINE = "ほしのひかり、すこしずつ、ちかづいてきたよ。";
const DEFAULT_SEED = 20260419;
const DEFAULT_GAIN = 4.0;
const SR = 48000;
const STEM_ORDER = ["vt_per", "vt_breath", "cloud_per", "cloud_noi", "air_noi", "vfric_rel", "unv"];

const USAGE = [
  "Usage: node tools/dm02-stem-lab/extract.mjs <out_dir> [options]",
  "",
  "Options:",
  "  --ref <git_ref>     Git commit/branch for dm02 codec/resolver (default: 8519dac)",
  "  --codec <path>      Local dm02_body_codec.mjs path (overrides --ref)",
  "  --resolver <path>   Local demon_dm02_resolver.mjs path (overrides --ref)",
  "  --text <string>     Japanese utterance to synthesize",
  "  --dm02 <path>       Pre-encoded .dm02 binary score (skips resolver)",
  "  --seed <int>        PRNG seed (default: 20260419)",
  "  --gain <num|auto>   WAV & embedded stem export gain (default: 4.0)",
].join("\n");

function printUsageAndExit(msg) {
  if (msg) console.error(`Error: ${msg}\n`);
  console.error(USAGE);
  process.exit(1);
}

function parseArgs(argv) {
  let outDir = null;
  let ref = PINNED_REF;
  let codecPath = null;
  let resolverPath = null;
  let text = DEFAULT_LINE;
  let dm02Path = null;
  let seed = DEFAULT_SEED;
  let gainArg = String(DEFAULT_GAIN);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg === "--ref") {
      if (i + 1 >= argv.length) printUsageAndExit("--ref requires a git ref");
      ref = argv[++i];
    } else if (arg === "--codec") {
      if (i + 1 >= argv.length) printUsageAndExit("--codec requires a file path");
      codecPath = path.resolve(argv[++i]);
    } else if (arg === "--resolver") {
      if (i + 1 >= argv.length) printUsageAndExit("--resolver requires a file path");
      resolverPath = path.resolve(argv[++i]);
    } else if (arg === "--text") {
      if (i + 1 >= argv.length) printUsageAndExit("--text requires a string");
      text = argv[++i];
    } else if (arg === "--dm02") {
      if (i + 1 >= argv.length) printUsageAndExit("--dm02 requires a file path");
      dm02Path = path.resolve(argv[++i]);
    } else if (arg === "--seed") {
      if (i + 1 >= argv.length) printUsageAndExit("--seed requires an integer");
      const raw = argv[++i];
      if (!/^-?\d+$/.test(raw)) printUsageAndExit(`Invalid --seed integer: ${raw}`);
      seed = Number.parseInt(raw, 10);
    } else if (arg === "--gain") {
      if (i + 1 >= argv.length) printUsageAndExit("--gain requires a number or 'auto'");
      gainArg = argv[++i];
    } else if (arg.startsWith("-")) {
      printUsageAndExit(`Unknown option: ${arg}`);
    } else if (outDir === null) {
      outDir = path.resolve(arg);
    } else {
      printUsageAndExit(`Unexpected positional argument: ${arg}`);
    }
  }

  if (!outDir) printUsageAndExit("Missing required <out_dir> argument");
  let gain = null;
  if (gainArg.toLowerCase() === "auto") {
    gain = "auto";
  } else {
    gain = Number(gainArg);
    if (!Number.isFinite(gain) || gain <= 0) {
      printUsageAndExit(`Invalid --gain value: ${gainArg}`);
    }
  }
  return { outDir, ref, codecPath, resolverPath, text, dm02Path, seed, gain };
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function gitResolveCommit(ref) {
  try {
    return execFileSync("git", ["-C", REPO, "rev-parse", "--verify", `${ref}^{commit}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw new Error(
      `Git ref "${ref}" is not available locally. Try fetching it first:\n  git fetch origin ${ref}`
    );
  }
}

function gitShow(commit, relPath) {
  try {
    return execFileSync("git", ["-C", REPO, "show", `${commit}:${relPath}`], {
      maxBuffer: 16e6,
      stdio: ["ignore", "pipe", "pipe"],
    }).toString("utf8");
  } catch {
    throw new Error(`File "${relPath}" not found at git commit ${commit.slice(0, 12)}.`);
  }
}

function verifyPinnedDigest(label, actual, expected) {
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${label}: expected ${expected}, got ${actual}`);
  }
  console.log(`SHA-256 OK: ${label} (${actual.slice(0, 12)}…)`);
}

function writeWavInt16(filePath, floatArr, gain, sr = SR) {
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
      throw new Error(
        `Clipping detected in ${path.basename(filePath)} at sample ${i}: ${q} (try --gain auto)`
      );
    }
    buf.writeInt16LE(q, 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
  return buf;
}

function gzipInt16Base64(floatArr, gain) {
  const buf = Buffer.alloc(floatArr.length * 2);
  for (let i = 0; i < floatArr.length; i++) {
    const q = Math.round(floatArr[i] * gain * 32767);
    if (Math.abs(q) > 32767) {
      throw new Error(`Clipping in gzip buffer at sample ${i}: ${q} (try --gain auto)`);
    }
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
  if (typeof target === "string") {
    if (!src.includes(target)) {
      throw new Error(`Instrumentation anchor not found: ${label}`);
    }
    return src.replace(target, repl);
  }
  if (!target.test(src)) {
    throw new Error(`Instrumentation anchor not found: ${label}`);
  }
  return src.replace(target, repl);
}

function replaceInsideDecodeDm02(src, pattern, repl, label) {
  const fnIdx = src.indexOf("function decodeDm02(");
  if (fnIdx < 0) throw new Error("Instrumentation anchor not found: function decodeDm02(");
  const head = src.slice(0, fnIdx);
  const tail = src.slice(fnIdx);
  return head + mustReplace(tail, pattern, repl, label);
}

function instrumentCodec(codSrc) {
  let instCode = codSrc.replaceAll("export ", "");
  const hasRelVtInj = /const vtOut = stepTractChain\(vt,\s*ePer \+ nAsp \+ nLo \+ nExh \+ relVtInj\);/.test(instCode);

  instCode = replaceInsideDecodeDm02(
    instCode,
    "const out = new Float32Array(totalSamples);",
    `const out = new Float32Array(totalSamples);
  const sVtPer = new Float64Array(totalSamples);
  const sVtBreath = new Float64Array(totalSamples);
  const sCloudPer = new Float64Array(totalSamples);
  const sCloudNoi = new Float64Array(totalSamples);
  const sAirNoi = new Float64Array(totalSamples);
  const sVfricRel = new Float64Array(totalSamples);
  const sUnv = new Float64Array(totalSamples);
  const vtPerCh = makeTractChain(sr);
  const vtBrCh = makeTractChain(sr);
  ${hasRelVtInj ? "const vtRelCh = makeTractChain(sr);" : ""}
  const cldPerCh = makeCloudChain(sr);
  const cldNoiCh = makeCloudChain(sr);`,
    "stem buffers"
  );

  const updMatches = instCode.match(/updateTractChain\(vt,\s*([^;]+)\);/g);
  if (!updMatches || updMatches.length < 1) {
    throw new Error("Instrumentation anchor not found: updateTractChain(vt, ...)");
  }
  instCode = instCode.replaceAll(
    /updateTractChain\(vt,\s*([^;]+)\);/g,
    hasRelVtInj
      ? "$& updateTractChain(vtPerCh, $1); updateTractChain(vtBrCh, $1); updateTractChain(vtRelCh, $1);"
      : "$& updateTractChain(vtPerCh, $1); updateTractChain(vtBrCh, $1);"
  );

  if (hasRelVtInj) {
    instCode = replaceInsideDecodeDm02(
      instCode,
      /const vtOut = stepTractChain\(vt,\s*ePer \+ nAsp \+ nLo \+ nExh \+ relVtInj\);/,
      `const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh + relVtInj);
        sVtPer[baseIdx + s] += stepTractChain(vtPerCh, ePer);
        sVtBreath[baseIdx + s] += stepTractChain(vtBrCh, nAsp + nLo + nExh);
        sVfricRel[baseIdx + s] += stepTractChain(vtRelCh, relVtInj);`,
      "vtOut split (with relVtInj)"
    );
  } else {
    instCode = replaceInsideDecodeDm02(
      instCode,
      /const vtOut = stepTractChain\(vt,\s*ePer \+ nAsp \+ nLo \+ nExh\);/,
      `const vtOut = stepTractChain(vt, ePer + nAsp + nLo + nExh);
        sVtPer[baseIdx + s] += stepTractChain(vtPerCh, ePer);
        sVtBreath[baseIdx + s] += stepTractChain(vtBrCh, nAsp + nLo + nExh);`,
      "vtOut split"
    );
  }

  instCode = replaceInsideDecodeDm02(
    instCode,
    /const cloudExc =\s*\(\s*([\s\S]*?invCloudPer)\s*\+\s*([\s\S]*?invCloudNoiRms)\s*\)\s*\*\s*cloudGain;\s*const cloudOut = stepAirChain\(cloudCh, cloudExc\);/,
    (_, perExpr, noiExpr) => `const _cp = (${perExpr}) * cloudGain;
        const _cn = (${noiExpr}) * cloudGain;
        const cloudOut = stepAirChain(cloudCh, _cp + _cn);
        sCloudPer[baseIdx + s] += stepAirChain(cldPerCh, _cp);
        sCloudNoi[baseIdx + s] += stepAirChain(cldNoiCh, _cn);`,
    "cloudExc split"
  );

  instCode = replaceInsideDecodeDm02(
    instCode,
    "out[baseIdx + s] += vtOut + cloudOut + airOut + relOut + vFricOut;",
    `out[baseIdx + s] += vtOut + cloudOut + airOut + relOut + vFricOut;
        sAirNoi[baseIdx + s] += airOut;
        sVfricRel[baseIdx + s] += relOut + vFricOut;`,
    "voiced sum"
  );

  instCode = replaceInsideDecodeDm02(
    instCode,
    /out\[baseIdx \+ s\] \+=\s*stepTractChain\(vt,\s*0\.0\)\s*\+\s*stepAirChain\(cloudCh,\s*0\.0\)\s*\+\s*stepAirChain\(airCh,\s*0\.0\)\s*\+\s*stepBiquad\(vFricBp2,\s*stepBiquad\(vFricBp1,\s*0\.0\)\)\s*\*\s*0\.0;/,
    `const _a0 = stepAirChain(airCh, 0.0);
        out[baseIdx + s] +=
          stepTractChain(vt, 0.0) +
          stepAirChain(cloudCh, 0.0) +
          _a0 +
          stepBiquad(vFricBp2, stepBiquad(vFricBp1, 0.0)) * 0.0;
        sVtPer[baseIdx + s] += stepTractChain(vtPerCh, 0.0);
        sVtBreath[baseIdx + s] += stepTractChain(vtBrCh, 0.0);
        ${hasRelVtInj ? "sVfricRel[baseIdx + s] += stepTractChain(vtRelCh, 0.0);" : ""}
        sCloudPer[baseIdx + s] += stepAirChain(cldPerCh, 0.0);
        sCloudNoi[baseIdx + s] += stepAirChain(cldNoiCh, 0.0);
        sAirNoi[baseIdx + s] += _a0;`,
    "ring-down split"
  );

  let unvEngine = "unknown";
  if (instCode.includes("fftRe[BURST_OFF + s] * HANN_BURST[s]")) {
    unvEngine = "stft_ola";
    instCode = replaceInsideDecodeDm02(
      instCode,
      "if (dst >= 0 && dst < totalSamples) out[dst] += fftRe[BURST_OFF + s] * HANN_BURST[s];",
      "if (dst >= 0 && dst < totalSamples) { const _u = fftRe[BURST_OFF + s] * HANN_BURST[s]; out[dst] += _u; sUnv[dst] += _u; }",
      "unv STFT burst"
    );
    instCode = replaceInsideDecodeDm02(
      instCode,
      "if (dst >= 0 && dst < totalSamples) out[dst] += fftRe[s] * w;",
      "if (dst >= 0 && dst < totalSamples) { const _u = fftRe[s] * w; out[dst] += _u; sUnv[dst] += _u; }",
      "unv STFT body"
    );
  } else if (instCode.includes("stepAirChain(unvCh, unvGauss() * gInst * env)")) {
    unvEngine = "time_domain";
    instCode = replaceInsideDecodeDm02(
      instCode,
      "out[baseIdx + s] += stepAirChain(unvCh, unvGauss() * gInst * env);",
      "const _u = stepAirChain(unvCh, unvGauss() * gInst * env); out[baseIdx + s] += _u; sUnv[baseIdx + s] += _u;",
      "unv TD body"
    );
    instCode = replaceInsideDecodeDm02(
      instCode,
      "out[baseIdx + s] += stepAirChain(unvCh, 0.0) * tw;",
      "const _u = stepAirChain(unvCh, 0.0) * tw; out[baseIdx + s] += _u; if (baseIdx + s < totalSamples) sUnv[baseIdx + s] += _u;",
      "unv TD ring-down"
    );
  } else {
    throw new Error("Could not detect Pass 3C unvoiced engine (expected STFT OLA or continuous TD)");
  }

  instCode = replaceInsideDecodeDm02(
    instCode,
    "const x = out[i] + edge * (wLow * gLow + roomAirY1 * gAir);",
    "const _fl = edge * (wLow * gLow + roomAirY1 * gAir); sVtBreath[i] += _fl; const x = out[i] + _fl;",
    "room floor into vt_breath"
  );

  instCode = replaceInsideDecodeDm02(
    instCode,
    /return out;\s*\n\}/,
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
      unv: applyDc(sUnv),
    },
  };
}`,
    "dc block return"
  );

  return { instCode, unvEngine, hasRelVtInj };
}

function detectMarkers(rows, isDefaultCanonicalLine) {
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

  let raw = [];
  if (isDefaultCanonicalLine) {
    const suMark = sRuns.find((r) => r.startMs >= 1000) || sRuns[0];
    const zuMark = vfRuns[0];
    const tsuMark = affRuns.length >= 2 ? affRuns[0] : null;
    const chiMark = affRuns[affRuns.length - 1];
    const dzuMark = vfRuns[vfRuns.length - 1];
    const iAfterDzu = dzuMark
      ? vRuns.find((r) => r.startMs >= dzuMark.endMs - 20) || vRuns[vRuns.length - 1]
      : vRuns[vRuns.length - 1];
    raw = [
      suMark ? { id: "s", label: "す /s/", startMs: suMark.startMs, endMs: suMark.endMs } : null,
      zuMark ? { id: "z1", label: "ず /z/", startMs: zuMark.startMs, endMs: zuMark.endMs } : null,
      tsuMark ? { id: "ts", label: "つ /ts/", startMs: tsuMark.startMs, endMs: tsuMark.endMs } : null,
      chiMark ? { id: "ch", label: "ち /ch/", startMs: chiMark.startMs, endMs: chiMark.endMs } : null,
      dzuMark ? { id: "z2", label: "づ /z/", startMs: dzuMark.startMs, endMs: dzuMark.endMs } : null,
      iAfterDzu ? { id: "i", label: "づいて・い /i/", startMs: iAfterDzu.startMs, endMs: iAfterDzu.endMs } : null,
    ].filter(Boolean);
  } else {
    for (const r of sRuns) raw.push({ id: "s", label: "/s/", startMs: r.startMs, endMs: r.endMs });
    for (const r of vfRuns) raw.push({ id: "z", label: "/z/", startMs: r.startMs, endMs: r.endMs });
    for (const r of affRuns) raw.push({ id: "aff", label: "/aff/", startMs: r.startMs, endMs: r.endMs });
    for (const r of vRuns) raw.push({ id: "i", label: "/i/", startMs: r.startMs, endMs: r.endMs });
  }

  raw.sort((a, b) => a.startMs - b.startMs);
  const dedup = [];
  const seenStart = new Set();
  for (const m of raw) {
    if (seenStart.has(m.startMs)) continue;
    seenStart.add(m.startMs);
    dedup.push(m);
  }
  if (dedup.length <= 8) return dedup;
  const picked = [];
  for (let i = 0; i < 8; i++) {
    picked.push(dedup[Math.round((i * (dedup.length - 1)) / 7)]);
  }
  return picked;
}

const opts = parseArgs(process.argv.slice(2));
fs.mkdirSync(opts.outDir, { recursive: true });

let resolvedCommit = null;
let shortRef = "local";
let codSrc;
let codecFromGit = false;
if (opts.codecPath) {
  codSrc = fs.readFileSync(opts.codecPath, "utf8");
  shortRef = `file:${path.basename(opts.codecPath)}`;
} else {
  resolvedCommit = gitResolveCommit(opts.ref);
  shortRef = resolvedCommit === PINNED_COMMIT ? PINNED_REF : resolvedCommit.slice(0, 7);
  codSrc = gitShow(resolvedCommit, "neon/dm01/dm02_body_codec.mjs");
  codecFromGit = true;
  if (resolvedCommit === PINNED_COMMIT) {
    verifyPinnedDigest("neon/dm01/dm02_body_codec.mjs", sha256(codSrc), PINNED_CODEC_SHA256);
  }
}

const codUrl = "data:text/javascript;base64," + Buffer.from(codSrc).toString("base64");
const modCod = await import(codUrl);

let dm02;
let refPcm;
let lineLabel;
let resolverCommit = null;
let resolverFromGit = false;
let sourceLabel = shortRef;

if (opts.dm02Path) {
  // parseDm02Bytes enforces Buffer.isBuffer(buf), so pass raw Buffer directly
  dm02 = fs.readFileSync(opts.dm02Path);
  refPcm = modCod.decodeDm02(dm02, { seed: opts.seed });
  lineLabel = `dm02:${path.basename(opts.dm02Path)}`;
} else {
  let resSrc;
  if (opts.resolverPath) {
    resSrc = fs.readFileSync(opts.resolverPath, "utf8");
  } else if (opts.codecPath) {
    const sibling = path.join(path.dirname(opts.codecPath), "demon_dm02_resolver.mjs");
    if (fs.existsSync(sibling)) {
      resSrc = fs.readFileSync(sibling, "utf8");
    } else {
      resolverCommit = gitResolveCommit(opts.ref);
      resSrc = gitShow(resolverCommit, "neon/dm01/demon_dm02_resolver.mjs");
      resolverFromGit = true;
    }
  } else {
    resolverCommit = resolvedCommit;
    resSrc = gitShow(resolverCommit, "neon/dm01/demon_dm02_resolver.mjs");
    resolverFromGit = true;
  }
  if (resolverFromGit && resolverCommit === PINNED_COMMIT) {
    verifyPinnedDigest("neon/dm01/demon_dm02_resolver.mjs", sha256(resSrc), PINNED_RESOLVER_SHA256);
  }
  const modRes = await import(
    "data:text/javascript;base64," + Buffer.from(resSrc.replaceAll("./dm02_body_codec.mjs", codUrl)).toString("base64")
  );
  const syn = modRes.synthesizeDemonDm02(opts.text, { seed: opts.seed });
  dm02 = syn.dm02;
  refPcm = syn.pcm;
  lineLabel = opts.text;
}

if (opts.codecPath && opts.resolverPath) {
  sourceLabel = `file:${path.basename(opts.codecPath)} + ${path.basename(opts.resolverPath)}`;
}

const parsed = modCod.parseDm02Bytes(dm02);
const K = refPcm.length;
const rows = parsed.rows;
const { instCode, unvEngine, hasRelVtInj } = instrumentCodec(codSrc);

console.log(
  `Loaded ${sourceLabel} | unv=${unvEngine}${hasRelVtInj ? " +relVtInj" : ""} | "${lineLabel}" | nRows=${rows.length} | samples=${K} (${(K / SR).toFixed(2)} s) | seed=${opts.seed}`
);

const { out: fullOut, stems } = Function("dm02", "seed", instCode + "\nreturn decodeDm02(dm02,{seed});")(
  dm02,
  opts.seed
);

let maxRefErr = 0;
let maxAddErr = 0;
let addSqErr = 0;
for (let i = 0; i < K; i++) {
  const er = Math.abs(fullOut[i] - refPcm[i]);
  if (er > maxRefErr) maxRefErr = er;
  let sum = 0;
  for (const key of STEM_ORDER) sum += stems[key][i];
  const ea = Math.abs(sum - refPcm[i]);
  if (ea > maxAddErr) maxAddErr = ea;
  addSqErr += ea * ea;
}
const addRmsErr = Math.sqrt(addSqErr / Math.max(1, K));
const fullPeak = peakAbs(refPcm);
const softClipActive = fullPeak >= 0.775;

console.log(`REF CHECK: max|instFull - refPcm| = ${maxRefErr.toExponential(3)}`);
console.log(`ADDITIVE CHECK: max|sum(7 stems) - full| = ${maxAddErr.toExponential(3)}, rmsErr = ${addRmsErr.toExponential(3)}`);
if (maxRefErr > 1e-7) {
  throw new Error(`Instrumentation mismatch: maxRefErr=${maxRefErr}`);
}
if (!softClipActive && maxAddErr >= 1e-6) {
  throw new Error(`Additive invariant failed: maxAddErr=${maxAddErr}`);
}
if (softClipActive) {
  console.warn(`WARN: full peak ${fullPeak.toFixed(4)} >= 0.775 — softClipC1 active; additive residual is expected.`);
}

const sepCurtainVfric = addArrays([stems.cloud_noi, stems.air_noi, stems.vfric_rel]);
const sepAllNonTract = addArrays([stems.cloud_noi, stems.air_noi, stems.vfric_rel, stems.unv]);
const minusCurtainVfric = addArrays([stems.vt_per, stems.vt_breath, stems.cloud_per, stems.unv]);
const tractOnly = addArrays([stems.vt_per, stems.vt_breath]);

let exportGain = opts.gain;
if (exportGain === "auto") {
  let maxAll = fullPeak;
  for (const key of STEM_ORDER) maxAll = Math.max(maxAll, peakAbs(stems[key]));
  for (const mix of [sepCurtainVfric, sepAllNonTract, minusCurtainVfric, tractOnly]) {
    maxAll = Math.max(maxAll, peakAbs(mix));
  }
  const rawGain = Math.min(8.0, 0.88 / Math.max(maxAll, 1e-6));
  exportGain = Math.max(0.001, Math.floor(rawGain * 1000) / 1000);
  console.log(`Auto export gain: ${exportGain}x (maxAllPeak=${maxAll.toFixed(4)})`);
}

const fullWavBuf = writeWavInt16(path.join(opts.outDir, "full.wav"), refPcm, exportGain);
const fullSha = sha256(fullWavBuf);
const isPinnedDefaultRun =
  codecFromGit &&
  resolvedCommit === PINNED_COMMIT &&
  resolverFromGit &&
  resolverCommit === PINNED_COMMIT &&
  !opts.dm02Path &&
  opts.text === DEFAULT_LINE &&
  opts.seed === DEFAULT_SEED &&
  exportGain === DEFAULT_GAIN;
if (isPinnedDefaultRun) {
  verifyPinnedDigest("full.wav (4x gain)", fullSha, PINNED_FULL_WAV_SHA256);
}

for (const key of STEM_ORDER) {
  writeWavInt16(path.join(opts.outDir, `stem_${key}.wav`), stems[key], exportGain);
}
writeWavInt16(path.join(opts.outDir, "sep_curtain_vfric.wav"), sepCurtainVfric, exportGain);
writeWavInt16(path.join(opts.outDir, "sep_all_non_tract.wav"), sepAllNonTract, exportGain);
writeWavInt16(path.join(opts.outDir, "minus_curtain_vfric.wav"), minusCurtainVfric, exportGain);
writeWavInt16(path.join(opts.outDir, "tract_only.wav"), tractOnly, exportGain);

const isDefaultCanonicalLine = !opts.dm02Path && opts.text === DEFAULT_LINE;
const markers = detectMarkers(rows, isDefaultCanonicalLine);
console.log("Selected markers:", markers);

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
    desc: "気息 nAsp + 低域息 nLo + 句末吐息 nExh を声道通過 + 室温フロア。",
    group: "core",
  },
  cloud_per: {
    label: "cloud_per",
    ja: "5.3–6.3k 周期クラウド",
    desc: "makeCloudChain 内の声門周期成分（eLF）。",
    group: "core",
  },
  cloud_noi: {
    label: "cloud_noi",
    ja: "5.3–6.3k ノイズ幕（+palLift）",
    desc: "makeCloudChain 内の白色雑音成分（gauss）。/i/ では palLift。",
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
    ja: hasRelVtInj ? "有声摩擦＆パフ（＋声道注入）" : "有声摩擦「ず・づ」＆パフ",
    desc: hasRelVtInj
      ? "vFricOut + relOut + 声道注入リリース（relVtInj → vt）。"
      : "vFricOut（/z, j, d/ の 3–5.2 kHz 雑音）+ relOut（リリース破裂パフ）。",
    group: "noise",
  },
  unv: {
    label: "unv",
    ja: unvEngine === "time_domain" ? "無声子音 48kHz 時間領域" : "無声子音 100Hz STFT OLA",
    desc:
      unvEngine === "time_domain"
        ? "Pass 3C の 48 kHz 連続時間領域フィルタ無声エンジン（zero 100 Hz ripple）。"
        : "Pass 3C の 100 Hz ランダム位相 STFT OLA（/h, s, sh, ch, k, t, p, br/）。",
    group: "unv",
  },
};

const gainDb = 20 * Math.log10(exportGain);
const stemsOut = {};
let totalGzBytes = 0;
for (const key of STEM_ORDER) {
  const arr = stems[key];
  const gzB64 = gzipInt16Base64(arr, exportGain);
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
    rmsDbScaled: Number((rDb + gainDb).toFixed(2)),
    hp3kDbScaled: Number((hDb + gainDb).toFixed(2)),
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
  sourceLabel,
  refCommit: shortRef,
  resolvedCommit,
  unvEngine,
  hasRelVtInj,
  dm02Source: opts.dm02Path ? path.basename(opts.dm02Path) : null,
  line: lineLabel,
  seed: opts.seed,
  sampleRate: SR,
  samples: K,
  durationSec: Number((K / SR).toFixed(4)),
  exportGain,
  fullSha256: fullSha,
  fullRmsDb: Number(rmsDb(refPcm).toFixed(2)),
  fullHp3kDb: Number(hp3kDb(refPcm).toFixed(2)),
  fullPeak: Number(fullPeak.toFixed(5)),
  additiveCheck: {
    maxRefErr,
    maxAddErr,
    rmsAddErr: addRmsErr,
    softClipActive,
  },
  mixStats: {
    sep_curtain_vfric: { rmsDb: Number(rmsDb(sepCurtainVfric).toFixed(2)), hp3kDb: Number(hp3kDb(sepCurtainVfric).toFixed(2)) },
    sep_all_non_tract: { rmsDb: Number(rmsDb(sepAllNonTract).toFixed(2)), hp3kDb: Number(hp3kDb(sepAllNonTract).toFixed(2)) },
    minus_curtain_vfric: { rmsDb: Number(rmsDb(minusCurtainVfric).toFixed(2)), hp3kDb: Number(hp3kDb(minusCurtainVfric).toFixed(2)) },
    tract_only: { rmsDb: Number(rmsDb(tractOnly).toFixed(2)), hp3kDb: Number(hp3kDb(tractOnly).toFixed(2)) },
  },
  markers,
  stemOrder: STEM_ORDER,
  stems: stemsOut,
};

fs.writeFileSync(path.join(opts.outDir, "stems_payload.json"), JSON.stringify(payload));
console.log(`Wrote stems_payload.json (${(fs.statSync(path.join(opts.outDir, "stems_payload.json")).size / 1024).toFixed(1)} KB)`);
console.log(`full.wav SHA-256: ${fullSha}`);
