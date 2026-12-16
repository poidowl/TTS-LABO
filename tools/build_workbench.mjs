#!/usr/bin/env node
/**
 * tools/build_workbench.mjs — Bundles all Zero-Dependency src/ ES Modules + pre-computed
 * 15-clip (5 voices x L1/L2/Concat) live engine snapshot into a single instant-boot,
 * zero-CDN, offline-ready HTML5 Workbench (workbench.html + Canvas deliverable).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  synthBioReference,
  KUSANAGI_PRESETS,
  KUSANAGI_SR,
  DEFAULT_PROTOCOL,
  analyzeLagRgb,
  evaluateMirror16,
  concatSamplesWithPause,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function wrapModule(varName, relPath, preamble, exportsObj) {
  const raw = fs.readFileSync(path.join(ROOT, relPath), "utf8");
  const clean = raw
    .replace(/^#!\/usr\/bin\/env node\s*/m, "")
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^export\s+(const|let|var|function|async\s+function)\s+/gm, "$1 ")
    .replace(/<\/script/gi, "<\\/script");
  return `const ${varName} = (() => {\n${preamble ? preamble + "\n" : ""}${clean}\nreturn ${exportsObj};\n})();\n`;
}

const SOLO02_WASM_PATH = path.join(ROOT, "concepts/astra/talk-mc/solo02/solo02.wasm");
const solo02WasmBytes = fs.readFileSync(SOLO02_WASM_PATH);
const { instance: solo02Instance } = await WebAssembly.instantiate(solo02WasmBytes, {});
const solo02Exports = solo02Instance.exports;

function synthSolo02WasmNode(text, rate = 1.0) {
  const u8 = new TextEncoder().encode(text);
  const ptr = solo02Exports.alloc(u8.length);
  new Uint8Array(solo02Exports.memory.buffer, ptr, u8.length).set(u8);
  const rc = solo02Exports.synth(ptr, u8.length, rate);
  solo02Exports.dealloc(ptr, u8.length);
  if (rc !== 0) {
    const err = new TextDecoder().decode(
      new Uint8Array(solo02Exports.memory.buffer, solo02Exports.err_ptr(), solo02Exports.err_len())
    );
    throw new Error(`Solo02 Wasm error: ${err}`);
  }
  const samples = new Float32Array(
    solo02Exports.memory.buffer,
    solo02Exports.pcm_ptr(),
    solo02Exports.pcm_len()
  ).slice();
  return { samples, sr: 24000 };
}

function synthVoice(voice, text) {
  const seed = 2024;
  if (voice === "BioRef-Female") {
    const r = synthBioReference(text, { preset: "female_ideal", sr: 48000, seed: 2026 });
    return { samples: r.samples, sr: r.sr };
  }
  if (voice === "Astra-Solo02-Wasm") {
    return synthSolo02WasmNode(text, 1.0);
  }
  if (voice === "Chimera-01") {
    const r = synthChimera01(text, { seed });
    return { samples: r.samples, sr: r.sr };
  }
  if (voice === "Tokiko-Astra") {
    const r = synthKuda(text, { preset: "astra", srOut: 44100, seed });
    return { samples: r.samples, sr: 44100 };
  }
  if (voice === "Hikkoshi") {
    const r = synthHikkoshi(text, { preset: "kawaii", seed });
    return { samples: r.samples, sr: r.sampleRate };
  }
  if (voice === "Kusanagi") {
    const r = synthKusanagi(text, { ...KUSANAGI_PRESETS.toiki, seed });
    return { samples: r.samples || r, sr: KUSANAGI_SR };
  }
  throw new Error("Unknown voice: " + voice);
}

function toBase64U8(u8) {
  return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
}

function packClipSnapshot(id, voice, group, sentenceKey, samples, sr) {
  const durMs = (samples.length / sr) * 1000;
  const lag = analyzeLagRgb(samples, sr, {
    minTauMs: 0.25,
    maxTauMs: 760,
    nLog: 56,
    nLin: 32,
    stepMs: Math.max(12, Math.ceil(durMs / 64)),
  });
  const mirror = evaluateMirror16(samples, sr, { lagAnalysis: lag });
  // Extract a representative 25ms mid-utterance waveform slice (600 samples @ 24kHz) for instant microscope preview
  const midStart = Math.max(0, Math.min(samples.length - 1200, Math.floor(samples.length * 0.35)));
  const previewLen = Math.min(620, samples.length - midStart);
  const previewSlice = Array.from(samples.subarray(midStart, midStart + previewLen), (v) => Number(v.toFixed(4)));

  return {
    id,
    label: `${voice} [${sentenceKey}]`,
    voice,
    group,
    sentenceKey,
    sr,
    sampleLength: samples.length,
    previewStartRatio: Number((midStart / Math.max(1, samples.length)).toFixed(4)),
    previewSlice,
    mirror: {
      verdict: mirror.verdict,
      coreVetoCount: mirror.coreVetoCount,
      diagDefectCount: mirror.diagDefectCount,
      total10Pct: mirror.total10Pct,
      axes10: { ...mirror.axes10, loop: (mirror.axes10.loop || []).slice(0, 36) },
      invariants: mirror.invariants,
      mirrors: mirror.mirrors,
      lag: {
        nT: lag.nT,
        nLog: lag.nLog,
        nLin: lag.nLin,
        minTauMs: lag.minTauMs,
        maxTauMs: lag.maxTauMs,
        tMs: lag.tMs,
        logTauMs: lag.logTauMs,
        linTauMs: lag.linTauMs,
        logRgbB64: toBase64U8(lag.logRgb),
        linRgbB64: toBase64U8(lag.linRgb),
        summary: lag.summary,
      },
    },
  };
}

console.log("Pre-computing 18-clip (6 voices incl. Astra Solo 02 Wasm x L1/L2/Concat) boot snapshot...");
const bootIdeal = [];
const bootCand = [];
const voices = [
  { voice: "BioRef-Female", group: "ideal" },
  { voice: "Astra-Solo02-Wasm", group: "candidate" },
  { voice: "Chimera-01", group: "candidate" },
  { voice: "Tokiko-Astra", group: "candidate" },
  { voice: "Hikkoshi", group: "candidate" },
  { voice: "Kusanagi", group: "candidate" },
];

for (const v of voices) {
  const s1 = synthVoice(v.voice, DEFAULT_PROTOCOL.L1);
  const s2 = synthVoice(v.voice, DEFAULT_PROTOCOL.L2);
  const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, DEFAULT_PROTOCOL.pauseSec);
  const target = v.group === "ideal" ? bootIdeal : bootCand;
  target.push(
    packClipSnapshot(`${v.group}_${v.voice}_L1`, v.voice, v.group, "L1", s1.samples, s1.sr),
    packClipSnapshot(`${v.group}_${v.voice}_L2`, v.voice, v.group, "L2", s2.samples, s2.sr),
    packClipSnapshot(`${v.group}_${v.voice}_CONCAT`, v.voice, v.group, "CONCAT", sc, s1.sr)
  );
}

const snapshotCode = `const BOOT_SNAPSHOT = ${JSON.stringify({ ideal: bootIdeal, cand: bootCand })};\n`;
const solo02WasmCode = `const SOLO02_WASM_B64 = "${solo02WasmBytes.toString("base64")}";\n`;

const bundle = [
  snapshotCode,
  solo02WasmCode,
  wrapModule("ModWav", "src/wav.mjs", "", "{ encodeWav, decodeWav, resampleTo, concatSamplesWithPause }"),
  wrapModule("ModFilter1D", "src/filter1d.mjs", "", "{ PD_REF, evaluate10Axes, formatLabReport, fwhmMatch, downsample24k }"),
  wrapModule("ModLagRgb", "src/lag_rgb.mjs", "const { resampleTo } = ModWav;", "{ WORK_SR, analyzeLagRgb, summarizeLagRgb }"),
  wrapModule("ModBioRef", "src/bio_ref.mjs", "", "{ makeBioRng, synthBioReference }"),
  wrapModule("EngineKuda", "src/engines/kuda.mjs", "", "{ synthKuda, KUDA_PRESETS }"),
  wrapModule("EngineHikkoshi", "src/engines/hikkoshi.mjs", "", "{ synthesize, PRESETS }"),
  wrapModule("EngineKusanagi", "src/engines/hitofude.mjs", "", "{ makeHitofude, PRESETS, SR }"),
  wrapModule(
    "EngineChimera",
    "src/engines/chimera01.mjs",
    "const { synthKuda } = EngineKuda;\nconst { encodeWav } = ModWav;",
    "{ synthChimera01 }"
  ),
  wrapModule(
    "ModMirror",
    "src/mirror_audit.mjs",
    "const { evaluate10Axes } = ModFilter1D;\nconst { analyzeLagRgb } = ModLagRgb;\nconst { resampleTo } = ModWav;",
    "{ DEFAULT_PROTOCOL, extractZeroFftInvariants, evaluateMirror16, computeLagDiff, auditDiscrimination, formatDiscriminationMarkdown }"
  ),
].join("\n");

const tpl = fs.readFileSync(path.join(__dirname, "workbench_template.html"), "utf8");
const html = tpl.replace("/* __INJECT_BUNDLE__ */", () => bundle);

const outRepoWorkbench = path.join(ROOT, "workbench.html");
fs.writeFileSync(outRepoWorkbench, html, "utf8");
console.log(`Built ${outRepoWorkbench} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);

const outDeliverable = process.argv[2];
if (outDeliverable) {
  fs.mkdirSync(path.dirname(path.resolve(outDeliverable)), { recursive: true });
  fs.writeFileSync(path.resolve(outDeliverable), html, "utf8");
  console.log(`Copied Canvas deliverable -> ${path.resolve(outDeliverable)}`);
}
