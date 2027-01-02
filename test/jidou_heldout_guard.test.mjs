import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hashSamples, synthHeldoutUtterance } from "../tools/carbon-eval/synth_heldout.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const HELDOUT = path.join(ROOT, "tools/carbon-eval/heldout_ja.json");
const SPEAKERS = path.join(ROOT, "tools/carbon-eval/heldout_speakers.json");
const LOCK = path.join(ROOT, "tools/carbon-eval/heldout.lock.json");
const DEV = path.join(ROOT, "tools/carbon-eval/corpus_ja.json");

const ALLOWED_HELDOUT_READERS = new Set([
  "tools/carbon-eval/heldout_ja.json",
  "tools/carbon-eval/heldout_speakers.json",
  "tools/carbon-eval/heldout.lock.json",
  "tools/carbon-eval/synth_heldout.mjs",
  "tools/carbon-eval/run_jidou_split_eval.mjs",
  "tools/carbon-eval/write_heldout_lock.mjs",
  "tools/carbon-eval/run_jidou_oracle_bounds.mjs",
  "tools/carbon-eval/run_jidou_history_eval.mjs",
  "tools/carbon-eval/write_threshold_inventory.mjs",
  "concepts/jidou/measurements/falsify_v13.json",
  "test/jidou_heldout_guard.test.mjs",
  "concepts/jidou/RESULTS_FALSIFY.md",
  "concepts/jidou/RESULTS_V15_HELDOUT.md",
  "concepts/jidou/measurements/v15_heldout.json",
  "concepts/jidou/PREREG_v1.4.md",
  "concepts/jidou/THRESHOLD_INVENTORY.md",
  "concepts/jidou/README.md",
  "tools/carbon-eval/README.md",
  "tools/carbon-eval/run_ear_sindy_eval.mjs",
  "concepts/ear-sindy/README.md",
  "concepts/ear-sindy/PREREG.md",
  "concepts/ear-sindy/RESULTS.md",
  "concepts/ear-sindy/RULES.md",
  "concepts/ear-sindy/measurements/dev.json",
  "concepts/ear-sindy/measurements/heldout.json",
  "concepts/ear-sindy/measurements/prereg_dev.json",
  "concepts/ear-sindy/measurements/heldout.json",
  "concepts/ear-sindy/measurements/jsut_test.json",
  "concepts/ear-sindy/measurements/model.json",
]);

const TUNING_PATH_HINTS = [
  "src/mimi_jidou.mjs",
  "concepts/jidou/v15/mimi_jidou.mjs",
  "cli.mjs",
  "tools/carbon-eval/run_asr_cer.mjs",
  "tools/carbon-eval/corpus_ja.json",
];

function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function walk(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "node_modules" || ent.name === ".git") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

test("sealed held-out lock matches sentence list, speakers, and generated audio hashes", () => {
  assert.ok(fs.existsSync(LOCK), "heldout.lock.json must exist");
  const lock = JSON.parse(fs.readFileSync(LOCK, "utf8"));
  assert.equal(lock.sealed, true);
  assert.equal(sha256File(HELDOUT), lock.files["heldout_ja.json"]);
  assert.equal(sha256File(SPEAKERS), lock.files["heldout_speakers.json"]);

  const heldout = JSON.parse(fs.readFileSync(HELDOUT, "utf8"));
  const speakers = JSON.parse(fs.readFileSync(SPEAKERS, "utf8")).speakers;
  const dev = JSON.parse(fs.readFileSync(DEV, "utf8"));
  const devKana = new Set(dev.map((x) => x.kana));
  const devText = new Set(dev.map((x) => x.text));
  assert.equal(heldout.length, lock.nSentences);
  assert.equal(speakers.length, lock.nSpeakers);
  for (const item of heldout) {
    assert.ok(!devKana.has(item.kana), `held-out kana overlaps DEV: ${item.id}`);
    assert.ok(!devText.has(item.text), `held-out text overlaps DEV: ${item.id}`);
  }

  // Spot-check two deterministic waveforms; full hash sweep is done by write_heldout_lock.mjs.
  const probes = [
    [speakers[0], heldout[0]],
    [speakers[speakers.length - 1], heldout[heldout.length - 1]],
  ];
  for (const [speaker, item] of probes) {
    const wav = synthHeldoutUtterance(speaker, item);
    const key = `${speaker.id}/${item.id}`;
    assert.equal(hashSamples(wav.samples, wav.sr), lock.audioSha256[key], `audio hash drift: ${key}`);
  }
});

test("tuning and diagnosis scripts do not read the sealed held-out set", () => {
  const files = walk(ROOT).filter((f) => /\.(mjs|js|json|md|py)$/.test(f));
  const offenders = [];
  for (const full of files) {
    const rel = path.relative(ROOT, full).replaceAll("\\", "/");
    if (ALLOWED_HELDOUT_READERS.has(rel)) continue;
    const body = fs.readFileSync(full, "utf8");
    if (/heldout_ja\.json|heldout_speakers\.json|heldout\.lock\.json/.test(body)) {
      offenders.push(rel);
    }
  }
  assert.deepEqual(offenders, [], `held-out files referenced outside the allow-list: ${offenders.join(", ")}`);

  for (const rel of TUNING_PATH_HINTS) {
    const body = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(
      /heldout_ja\.json|heldout_speakers\.json/.test(body),
      false,
      `${rel} must not read the sealed held-out set`
    );
  }

  const oracleCli = fs.readFileSync(path.join(ROOT, "cli.mjs"), "utf8");
  assert.ok(oracleCli.includes("corpus_ja.json"), "jidou corpus oracle remains on the DEV 12-sentence set");
  assert.equal(oracleCli.includes("heldout_ja.json"), false);
});

test("vendored v1.5 recognizer is the unmodified Carbon e5cbdc5e module", () => {
  const vendored = path.join(ROOT, "concepts/jidou/v15/mimi_jidou.mjs");
  assert.equal(
    sha256File(vendored),
    "149b466a9761ae1ab3587188b1302e96e3a897b31694e6417784600f227fcaa1"
  );
  const body = fs.readFileSync(vendored, "utf8");
  assert.match(body, /MIMI-Jidou v1\.5/);
  assert.equal(/heldout_ja\.json|heldout_speakers\.json/.test(body), false);
});
