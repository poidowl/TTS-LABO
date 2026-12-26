// Offline residual fit for an already approved, private MoraPlan voice.
// Only the nine smooth log-frequency coordinates reach the station.
import { join } from "node:path";
import { createHash } from "node:crypto";
import { loadVoice } from "../../akina/neon/voice.mjs";
import { fftRadix2 } from "../../live/fs01_d_metric.mjs";
import { readNotes } from "../kokoro/reading.mjs";
import { mainEntry, renderLine } from "../kokoro/runtime.mjs";
import { basis, envelope129 } from "./vessel-envelope.mjs";
import { readSet, savePair } from "./vessel-data.mjs";

const bands = Array.from({length: 20}, (_, i) => 400 * (i + 1));
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const center = a => { const m = mean(a); return a.map(x => x - m); };
const columns = Array.from({length: 9}, (_, k) => center(bands.map(hz => basis(hz)[k])));
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const averageShape = vectors => bands.map((_, k) => mean(vectors.map(row => row[k])));

// Minimize mean squared band-shape error plus a small ridge on coefficients.
// One vote per utterance. Subtract the constant component on both sides
// because the FS01 encoder allocates a fixed frame power budget.
export function fitResidual(deltas) {
  if (!Array.isArray(deltas) || !deltas.length ||
      deltas.some(a => a?.length !== bands.length || !a.every(Number.isFinite))) {
    throw Error("Expected finite, aligned spectral shapes");
  }
  const y = center(averageShape(deltas));
  const system = columns.map((a, i) => [
    ...columns.map((b, j) => dot(a, b) + (i === j ? 0.03 * bands.length : 0)),
    dot(a, y)
  ]);
  // Positive definite normal equations, only nine unknowns.
  for (const [j, pivot] of system.entries()) {
    const d = pivot[j];
    if (!(d > 0)) throw Error("Invalid spectral fit");
    for (let k = j; k < pivot.length; k++) pivot[k] /= d;
    for (const row of system) if (row !== pivot) {
      const scale = row[j];
      for (let k = j; k < row.length; k++) row[k] -= scale * pivot[k];
    }
  }
  const values = system.map(row => row.at(-1));
  // Scale the entire curve. Never clip individual spectral bins.
  const peak = Math.max(...envelope129(values).map(Math.abs));
  return {schema: "genesis.vessel.v1", coeffs: values.map(v => v * (3 / Math.max(3, peak)))};
}

// Same physical window and FFT bin spacing at 24 and 48 kHz. Use broad
// bands to compare colour without identifying an F0 or matching phases.
function shape(pcm, rate, midpoint) {
  const n = rate === 24000 ? 1024 : 2048;
  const re = new Float64Array(n), im = new Float64Array(n);
  const size = rate / 25, pos = Math.round(midpoint) - size / 2;
  if (pos < 0 || pos + size > pcm.length) throw Error("Window outside recording");
  for (let i = 0; i < size; i++) re[i] = pcm[pos + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1)));
  fftRadix2(re, im);
  const power = bands.map(hz => {
    let sum = 0;
    for (let i = Math.ceil((hz - 200) * n / rate); i < (hz + 200) * n / rate; i++)
      sum += re[i] ** 2 + im[i] ** 2;
    return sum;
  });
  const top = Math.max(...power);
  if (!(top > 0)) throw Error("Silent vowel window");
  return center(power.map(p => 10 * Math.log10(Math.max(1e-8, p / top))));
}

function request(text) {
  const kana = text.replace(/[ぁ-ゖ]/gu, c => String.fromCharCode(c.charCodeAt(0) + 96));
  return {text, moras: kana.match(/[ァ-ヶ][ャュョァィゥェォ]?|ー/gu) ?? []};
}

// A small kana can be a glide or its own mora. The parser and teacher
// must independently agree on the entire phone sequence. Expand only
// separately pronounced small kana. Keep punctuation and long marks.
export function expandReading(text, notes) {
  const full = {"ャ":"ヤ","ュ":"ユ","ョ":"ヨ","ァ":"ア","ィ":"イ","ゥ":"ウ","ェ":"エ","ォ":"オ"};
  const kata = text.replace(/[ぁ-ゖ]/gu, c => String.fromCharCode(c.charCodeAt(0) + 96));
  let i = 0, out = "";
  for (const c of kata) {
    if (!/[ァ-ヶー]/u.test(c)) { out += c; continue; }
    if (Object.hasOwn(full, c) && notes[i-1]?.syll === out.slice(-1) + c) {
      out += c;
      continue;
    }
    if (Object.hasOwn(full, c) && notes[i]?.syll !== full[c]) throw RangeError("Ambiguous small kana");
    out += full[c] ?? c;
    i++;
  }
  if (i !== notes.length) throw RangeError("Cannot reconcile written and spoken morae");
  // Preserve the original script. Converting the entire line to katakana
  // changes some long vowels and particles when it is parsed again.
  return Array.from(out, (c, j) => c === kata[j] ? text[j] :
    /[ぁ-ゖ]/u.test(text[j]) ? String.fromCharCode(c.charCodeAt(0) - 96) : c).join("");
}

function samePhones(notes, rows) {
  const phones = notes.flatMap(m => m.vc === "-" ? [m.v] : [m.vc, m.v]);
  const expected = rows.map(r => r.phone).filter(p => p !== "sil" && p !== "pau");
  return phones.length === expected.length && phones.every((p, i) => p === expected[i]);
}

// If the spelling alone is ambiguous, reconstruct the spoken kana in
// teacher order. Retain explicit teacher pauses and sentence-final marks.
// Caller must parse this again and check every phone, including devoicing.
export function spokenReading(ref, notes) {
  let k = 0, text = "";
  for (const {phone} of ref.rows) {
    if (phone === "pau") text += "、";
    if (/^(?:[aiueoAIUEON]|cl)$/.test(phone)) {
      const syll = notes[k++]?.syll;
      if (typeof syll !== "string" || !/^[ァ-ヶ]{1,2}$/u.test(syll)) throw Error("Invalid spoken mora");
      text += syll;
    }
  }
  if (k !== notes.length) throw Error("Mora count mismatch");
  return text + (ref.text.match(/[。！？!?]+$/u)?.[0] ?? "");
}

export function pairedRequest(ref, plan) {
  const req = request(ref.text);
  const nuclei = ref.rows.filter(r => /^(?:[aiueoAIUEON]|cl)$/.test(r.phone));
  const notes = readNotes(ref.text, nuclei, plan);
  if (!samePhones(notes, ref.rows)) throw Error("Teacher phone mismatch");
  if (req.moras.length === notes.length) return req;

  const candidates = new Set();
  try { candidates.add(expandReading(ref.text, notes)); }
  catch (e) { if (!(e instanceof RangeError)) throw e; }
  // A single extra mora can also be found by expanding one letter in
  // place. Keep the other words in their original orthography, since
  // transliteration can change particles, long vowels and devoicing.
  if (req.moras.length + 1 === notes.length) {
    for (let j = 1; j < ref.text.length; j++) {
      if (/[ゃゅょぁぃぅぇぉャュョァィゥェォ]/u.test(ref.text[j]))
        candidates.add(ref.text.slice(0,j) + String.fromCharCode(ref.text.charCodeAt(j)+1) + ref.text.slice(j+1));
    }
  }
  candidates.add(spokenReading(ref, notes));
  for (const text of candidates) {
    const expanded = request(text);
    if (expanded.moras.length !== notes.length) continue;
    try {
      if (samePhones(readNotes(text, expanded.moras, plan), ref.rows)) return expanded;
    } catch (e) {
      if (e.message !== "Incompatible reading") throw e;
    }
  }
  throw Error("Expanded reading changed phones");
}

export function checkSplit(train, test) {
  const seen = new Set(), waves = new Set();
  if (!train.length || !test.length) throw Error("Empty split");
  for (const {text, pcm} of [...train, ...test]) {
    const reading = request(text).moras.join("");
    const hash = createHash("sha256").update(pcm).digest("hex");
    if (!reading || seen.has(reading) || waves.has(hash)) throw Error("Repeated item");
    seen.add(reading);
    waves.add(hash);
  }
}

// Align by mora index, keeping long marks, closures and nasals in the
// indexing. Exclude a mismatch locally, never shift a later vowel onto it.
function windows(ref, line) {
  const nuclei = ref.rows.filter(r => /^(?:[aiueoAIUEON]|cl)$/.test(r.phone));
  if (line.marks.length !== nuclei.length) throw Error("Mora count mismatch");
  const pairs = [];
  for (const [i, r] of nuclei.entries()) {
    const m = line.marks[i];
    if (!/^[aiueo]$/.test(r.phone) || r.hi - r.lo < 960 || m.end - m.cEnd < 5) continue;
    const e = line.score.events.find(e => e.lo <= m.cEnd && m.end <= e.hi);
    if (e?.symbol !== r.phone || !/^[aiueo]$/.test(e.note?.v)) continue;
    const f = line.score.frames[m.centre];
    if (!f || f.row.slice(129, 134).every(x => x >= 0.9999)) continue;
    pairs.push({vowel: r.phone, target: shape(ref.pcm, 24000, (r.lo + r.hi) / 2), middle: (m.cEnd + m.end) * 240});
  }
  if (!pairs.length) throw Error("No comparable vowel");
  return pairs;
}

function differences(pairs, line) {
  return pairs.map(({target, middle}) => {
    const actual = shape(line.pcm, 48000, middle);
    return target.map((x, i) => x - actual[i]);
  });
}

function audit(a, b) {
  if (JSON.stringify(a.marks) !== JSON.stringify(b.marks) || a.pcm.length !== b.pcm.length ||
      !a.fs01.subarray(0, 16).equals(b.fs01.subarray(0, 16))) throw Error("Clock changed");
  let changed = 0;
  for (const e of a.score.events) for (let i = e.lo; i < e.hi; i++) {
    const start = 16 + 132 * i;
    if (a.fs01.subarray(start, start + 132).equals(b.fs01.subarray(start, start + 132))) continue;
    const x = a.score.frames[i], y = b.score.frames[i];
    if (!x || !y || e.group < 0 || !/^[aiueo]$/.test(e.symbol) || !/^[aiueo]$/.test(e.note?.v) ||
        i < e.lo + 2 || i >= e.hi - 2 || x.row.slice(129, 134).every(q => q >= 0.9999) ||
        x.hz !== y.hz || x.db !== y.db || x.shift !== y.shift ||
        x.row.slice(129).some((v, j) => v !== y.row[129 + j])) throw Error("Protected parameter changed");
    changed++;
  }
  return changed;
}

const mse = diffs => mean(diffs.map(d => dot(d,d) / d.length));
const voiceAt = dir => loadVoice(join(dir, "voice.laws.json"), join(dir, "units.json"));

const vowels = [..."aiueo"];
const bucket = () => Object.fromEntries(vowels.map(v => [v, []]));
const withProfile = (voice, vesselResidual) => ({...voice, model:{...voice.model, vesselResidual}});

// Pool within one vowel and one utterance only. Silent or unsupported
// vowels have the identity response. Never compensate for a missing vowel
// by borrowing the sign of a neighbouring vowel.
export function vowelFit(byVowel) {
  const coeffs = {};
  for (const v of vowels) coeffs[v] = byVowel[v].length
    ? fitResidual(byVowel[v]).coeffs : Array(9).fill(0);
  return {schema:"genesis.vessel.v2", byVowel:coeffs};
}

function grouped(pairs, line) {
  const errors = bucket();
  differences(pairs, line).forEach((delta, i) => errors[pairs[i].vowel].push(delta));
  return errors;
}

// The inverse projection is approximate. Reserve every fourth training
// line to check the actual forward render. No test sentence is used to
// select a coefficient, a direction, or a threshold.
export function validatedProfile(profile, evidence) {
  const byVowel = {};
  for (const v of vowels) {
    const votes = evidence[v];
    const keep = votes.length >= 4 && mean(votes) < 0 && votes.filter(d => d < 0).length > votes.length / 2;
    byVowel[v] = keep ? profile.byVowel[v] : Array(9).fill(0);
  }
  return {schema:"genesis.vessel.v2", byVowel};
}

function learnVowels(train, requests, voice) {
  const examples = bucket(), evidence = bucket(), dev = [];
  let trainingWindows = 0;
  train.forEach((ref, i) => {
    const line = renderLine(requests[i], voice);
    const pairs = windows(ref, line);
    const errors = grouped(pairs, line);
    trainingWindows += pairs.length;
    if (i % 4 === 3) dev.push({i, pairs, errors});
    else for (const v of vowels) if (errors[v].length) examples[v].push(averageShape(errors[v]));
    if ((i + 1) % 16 === 0) console.error("Measured readings", i + 1);
  });
  const candidate = vowelFit(examples);
  const trial = withProfile(voice, candidate);
  for (const {i, pairs, errors} of dev) {
    const after = grouped(pairs, renderLine(requests[i], trial));
    for (const v of vowels) if (errors[v].length) evidence[v].push(mse(after[v]) - mse(errors[v]));
  }
  const profile = validatedProfile(candidate, evidence);
  const active = vowels.filter(v => profile.byVowel[v].some(x => x !== 0));
  return {trainingWindows, development:dev.length, profile, active};
}

export function run(baseDir, trainDir, testDir, outDir) {
  const voice = voiceAt(baseDir);
  if (voice.model?.moraPlan?.version !== 1 || Object.hasOwn(voice.model, "vesselResidual"))
    throw Error("Expected first pass MoraPlan");
  const train = readSet(trainDir), test = readSet(testDir);
  checkSplit(train, test);
  const prepared = [...train, ...test].map(ref => pairedRequest(ref, voice.model.moraPlan));
  if (new Set(prepared.map(req => req.moras.join(""))).size !== prepared.length)
    throw Error("Repeated normalized reading");
  const {trainingWindows, development, profile, active} = learnVowels(train, prepared, voice);
  const fitted = withProfile(voice, profile);
  let clips = 0, changed = 0;
  const lines = test.map((ref, i) => {
    const req = prepared[train.length + i];
    const a = renderLine(req, voice), b = renderLine(req, fitted);
    changed += audit(a, b);
    for (const x of b.pcm) if (Math.abs(x) >= 1) clips++;
    const pairs = windows(ref, a);
    return {line:i+1, windows:pairs.length, before:mse(differences(pairs, a)), after:mse(differences(pairs, b))};
  });
  const before = Math.sqrt(mean(lines.map(x => x.before)));
  const after = Math.sqrt(mean(lines.map(x => x.after)));
  const wins = lines.filter(x => x.after < x.before).length;
  const ok = after < before && wins > test.length / 2 && changed > 0 && clips === 0;
  if (ok) {
    const pins = savePair(baseDir, outDir, profile, voice);
    const saved = voiceAt(outDir);
    if (saved.modelHash !== pins.modelHash || saved.unitsHash !== pins.unitsHash ||
        JSON.stringify(saved.model.vesselResidual) !== JSON.stringify(profile)) throw Error("Output mismatch");
  }
  return {training:train.length, development, active, trainingWindows, holdout:test.length, before, after, wins, changed, clips, ok, lines};
}

if (mainEntry(import.meta.url, process.argv[1])) {
  try {
    if (process.argv.length !== 6) {
      console.error("Usage: node fit-vessel.mjs BASE_PAIR TRAIN_DIR TEST_DIR NEW_PAIR");
      process.exit(1);
    }
    const report = run(...process.argv.slice(2));
    console.log(JSON.stringify(report));
    if (!report.ok) process.exitCode = 2;
  } catch {
    console.error("Vessel fit rejected. Check the base pair, reading tool and disjoint aligned sets.");
    process.exitCode = 1;
  }
}
