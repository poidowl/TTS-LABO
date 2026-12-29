// The two language operations are separate. A reference vowel belongs to
// the observation language. The planner knows only the requested output.
import { generate } from "../../akina/neon/algebra.mjs";
import { articulate } from "../english/instrument.mjs";
import { planEnglish } from "../english/prosody.mjs";
import { romancePlan, romanceVowel } from "./romance.mjs";
import { planGerman } from "../german/plan.mjs";
import { demoModel } from "./demo-model.mjs";

const japanese = demoModel();
export const samples = Object.freeze({
  ja: "おはよう。げんきですか？",
  en: "Good morning. How are you?",
  es: "Buenos días. ¿Cómo estás?",
  ca: "Bon dia. Com estàs?",
  de: "Guten Morgen. Wie geht es dir?",
});
// Keep the four speaker sources and the default loopback study unchanged.
export const languages = ["ja", "en", "es", "ca"];
export const destinations = Object.keys(samples);
const inventory = {
  ja: /^[aiueo]$/, es: /^[aeiou]$/, ca: /^[aeiouEO@]$/,
  en: /^(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)[012]$/,
};

export function reference(lang, key) {
  if (!languages.includes(lang)) throw Error("Unsupported reference language");
  if (!inventory[lang].test(key)) return null;
  if (lang === "ja") return japanese.A.targets[key].map(r => r.slice());
  if (lang !== "en") return romanceVowel(lang, key);
  // 5%, 20%, ..., 95% positions along an isolated 10-hop English vowel.
  const event = { phone: key.slice(0, -1), stress: Number(key.at(-1)),
    lo: 0, hi: 10, hz: Array(10).fill(220) };
  const rows = articulate([event]).map(f => f.row);
  return Array.from({length: 7}, (_, i) => {
    const t = 1.5 * i, l = Math.floor(t), r = Math.ceil(t);
    return rows[l].map((x,j) => x + (rows[r][j] - x) * (t - l));
  });
}

export function plan(lang, text = samples[lang]) {
  if (!destinations.includes(lang)) throw Error("Unsupported output language");
  let score;
  if (lang === "ja") score = generate(text, japanese);
  else if (lang === "en") {
    score = planEnglish(text, {pitch: 220});
    score.frames = articulate(score.events);
  } else if (lang === "de") score = planGerman(text);
  else score = romancePlan(lang, text);
  const events = score.events.map(e => ({
    phone: e.group === -1 || e.phone === "SIL" ? "SIL"
      : lang === "en" ? e.phone + (e.stress ?? "") : e.requested,
    stress: lang === "en" ? e.stress ?? null : lang === "ja" ? null : e.acc ?? false,
    lo: e.lo, hi: e.hi,
  }));
  if (!events.some(e => e.phone && e.phone !== "SIL") ||
      events.at(-1).hi !== score.frames.length || events.some((e,i) =>
        !e.phone || e.lo !== (events[i-1]?.hi ?? 0) || e.hi <= e.lo))
    throw Error("Expected contiguous, labelled speech events");
  return { lang, events, frames: score.frames,
    guesses: (score.words ?? []).filter(w => w.source === "guess").map(w => w.word) };
}
