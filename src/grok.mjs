/**
 * src/grok.mjs — one speak() entry over the lab's existing engines.
 * Haruko-family presets call synthHaruko. Solo 02 calls the committed Astra wasm.
 */
import {
  synthHaruko,
  HARUKO_PRESETS,
  normalizeJapaneseToHiragana,
} from "./engines/haruko.mjs";
import { synthSolo02, SOLO02_SR } from "./engines/solo02.mjs";

export const GROK_ENGINES = Object.freeze([
  ...Object.entries(HARUKO_PRESETS).map(([id, preset]) => Object.freeze({
    id,
    family: "haruko",
    sr: 48000,
    label: preset.label,
    aliases: Object.freeze([]),
  })),
  Object.freeze({
    id: "solo02",
    family: "solo02",
    sr: SOLO02_SR,
    label: "Astra Solo 02（かな → モーラ → KOE1 → 24 kHz WAV）",
    aliases: Object.freeze(["astra", "astra-solo02"]),
  }),
]);

export function resolveGrokEngine(name, opts = {}) {
  const key = String(name ?? "").trim().toLowerCase();
  if (!key) return null;
  const allowAlias = opts.aliases === true;
  return GROK_ENGINES.find((engine) => engine.id === key || (allowAlias && engine.aliases.includes(key))) || null;
}

export function formatGrokEngines() {
  return GROK_ENGINES.map((engine) => (
    engine.aliases.length ? `${engine.id} (${engine.aliases.join(", ")})` : engine.id
  )).join(", ");
}

function readingForSolo02(text) {
  const raw = String(text ?? "");
  if (!raw.trim()) return raw;
  return normalizeJapaneseToHiragana(raw);
}

function solo02Rate(opts) {
  if (opts.rate !== undefined) return Number(opts.rate);
  if (opts.tempo !== undefined) return Number(opts.tempo);
  return 1;
}

/**
 * Japanese text in, samples and WAV out.
 * `engine` selects a Haruko-family preset or Solo 02.
 * Aliases `astra` and `astra-solo02` select Solo 02.
 * @param {string} text
 * @param {object} [opts]
 */
export function synthGrok(text, opts = {}) {
  const engine = resolveGrokEngine(opts.engine ?? "haruko", { aliases: true });
  if (!engine) {
    throw new Error(`Unknown engine: ${opts.engine} (choose ${formatGrokEngines()})`);
  }
  if (engine.family === "haruko") {
    const seed = opts.seed ?? 2026;
    return synthHaruko(text, {
      preset: engine.id,
      seed,
      ...(opts.f0 !== undefined ? { baseF0: opts.f0 } : {}),
      ...(opts.silkHz !== undefined ? { silkFreq: opts.silkHz } : {}),
      ...(opts.tilt !== undefined ? { tiltDbPerOct: opts.tilt } : {}),
      ...(opts.tempo !== undefined ? { tempoRate: opts.tempo } : {}),
      ...(opts.async !== undefined ? { articulatorAsync: opts.async } : {}),
      ...(opts.openA !== undefined ? { openABloom: opts.openA } : {}),
      ...(opts.consClarity !== undefined ? { consonantClarity: opts.consClarity } : {}),
      ...(opts.vowelRichness !== undefined ? { vowelRichness: opts.vowelRichness } : {}),
    });
  }
  const reading = readingForSolo02(text);
  try {
    const spoken = synthSolo02(reading, { rate: solo02Rate(opts) });
    return { ...spoken, engine: "solo02", reading };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Solo 02: ${detail} (reading: ${reading || "∅"})`);
  }
}
