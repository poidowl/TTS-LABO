#!/usr/bin/env node
/**
 * Write tools/carbon-eval/heldout.lock.json from the sealed sentence list,
 * speaker recipe, and deterministically generated audio hashes.
 *
 * This script is allowed to read the held-out set because it only seals it.
 * Tuning scripts must not import or open these files.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashSamples, sha256Hex, synthHeldoutUtterance } from "./synth_heldout.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const heldoutPath = path.join(SCRIPT_DIR, "heldout_ja.json");
const speakersPath = path.join(SCRIPT_DIR, "heldout_speakers.json");
const lockPath = path.join(SCRIPT_DIR, "heldout.lock.json");

const heldoutRaw = fs.readFileSync(heldoutPath);
const speakersRaw = fs.readFileSync(speakersPath);
const heldout = JSON.parse(heldoutRaw.toString("utf8"));
const speakers = JSON.parse(speakersRaw.toString("utf8")).speakers;

const audio = {};
for (const speaker of speakers) {
  for (const item of heldout) {
    const wav = synthHeldoutUtterance(speaker, item);
    audio[`${speaker.id}/${item.id}`] = hashSamples(wav.samples, wav.sr);
    process.stderr.write(`lock ${speaker.id}/${item.id}\n`);
  }
}

const lock = {
  sealed: true,
  warning: "Held-out set. Do not use for diagnosis, threshold tuning, or hypothesis selection.",
  files: {
    "heldout_ja.json": sha256Hex(heldoutRaw),
    "heldout_speakers.json": sha256Hex(speakersRaw),
  },
  nSentences: heldout.length,
  nSpeakers: speakers.length,
  nUtterances: heldout.length * speakers.length,
  audioSha256: audio,
};

fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
console.log(`wrote ${lockPath} (${lock.nUtterances} utterance hashes)`);
