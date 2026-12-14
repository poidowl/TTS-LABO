import { getTokenizer } from "./vendor/kuromojin-3.1.0.mjs";

import { preparePaste } from "./mixed-input.mjs";

export const TEXT_LIMIT = 1200;
export const CHUNK_LIMIT = 320;
const PASTE_LIMIT = 600;
const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const PRONOUNCEABLE = /^[\p{Script=Hiragana}\p{Script=Katakana}ー、。，,.！？!?・… ]+$/u;
const DICT = "kuromojin@3.1.0/dict/kuromojin.dict";
const DICTIONARIES = ["https://cdn.jsdelivr.net/npm/" + DICT, "https://unpkg.com/" + DICT];
const DICT_INTEGRITY = "sha256-eo6f2q5jBW0haGBCveXZWIOPA42ORh/Uo2RTRVF9tMc=";
let tokenizerTask;

export function normalizeInput(value) {
  return String(value).replace(/[｡-ﾟ]+/gu, s => s.normalize("NFKC"))
    .normalize("NFC")
    // Solo 02 cannot attach small vowels to a bare vowel. Approximate loanwords.
    .replace(/([あいうえおアイウエオ])([ぁぃぅぇぉァィゥェォ])/gu,
      (_, lead, small) => lead + "あいうえおアイウエオ"["ぁぃぅぇぉァィゥェォ".indexOf(small)])
    .replace(/．/gu, ".").trim()
    .replace(/ *[\r\n]+ */gu, "、").replace(/\s+/gu, " ");
}

// Keep the words in parentheses, using a pause where needed.
function normalizeParentheses(text) {
  const pause = /[、。，,.！？!?・…()（）]/u;
  return text.replace(/ *[()（）] */gu, (match, i, all) => {
    const before = all[i - 1];
    const after = all[i + match.length];
    return !before || !after || pause.test(before) || pause.test(after) ? "" : "、";
  });
}

export function kanaReading(value) {
  const text = normalizeParentheses(normalizeInput(value));
  if ([...text].length > TEXT_LIMIT) throw new Error("読みが1200文字を超えています。少し短くしてください。");
  if (!KANA.test(text) || !PRONOUNCEABLE.test(text)) {
    throw new Error("「実際に読むかな」に、ひらがな・カタカナと句読点で読みを入れてください。");
  }
  return text;
}

export function needsDictionary(value) { return HAN.test(value); }

function spokenToken({ surface_form: s, pos, reading, pronunciation }) {
  if (pos === "助詞") {
    if (s === "は") return "わ";
    if (s === "へ") return "え";
    if (s === "を") return "お";
  }
  if (!HAN.test(s)) return s;
  const hint = [pronunciation, reading].find(x => x && x !== "*" && KANA.test(x) && PRONOUNCEABLE.test(x));
  return hint || s; // Keep unknown text visible so it can be corrected, never drop it.
}

async function downloadDictionary() {
  for (const url of DICTIONARIES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        integrity: DICT_INTEGRITY, signal: controller.signal,
        credentials: "omit", referrerPolicy: "no-referrer",
      });
      if (response.ok) return await response.blob();
    } catch { /* Try the second pinned copy. */ }
    finally { clearTimeout(timer); }
  }
  throw new Error("読み辞書を取得できませんでした。「実際に読むかな」に手入力するか、かなでお試しください。");
}

function loadTokenizer() {
  tokenizerTask ??= downloadDictionary().then(async blob => {
    const url = URL.createObjectURL(blob);
    try { return await getTokenizer({ dicPath: url + "#kuromojin.dict", noCacheTokenize: true }); }
    finally { URL.revokeObjectURL(url); }
  }).catch(error => { tokenizerTask = undefined; throw error; });
  return tokenizerTask;
}

export async function makeReading(value, tokenizerLoader = loadTokenizer) {
  if ([...String(value)].length > PASTE_LIMIT) throw new Error("入力は600文字までです。");
  const text = normalizeParentheses(normalizeInput(preparePaste(value)));
  if (!text) throw new Error("読ませたい日本語を入力してください。");
  if (!needsDictionary(text)) return text;
  const tokenizer = await tokenizerLoader();
  return normalizeInput(tokenizer.tokenize(text).map(spokenToken).join(""));
}

/** Keep short readings intact. Long paste jobs are scored in bounded chunks. */
export function splitReading(value) {
  const chars = [...kanaReading(value)];
  const parts = [];
  const pause = /[、。，,.！？!?・… ]/u;
  const dependent = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー]/u;
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + CHUNK_LIMIT, chars.length);
    if (end < chars.length) {
      const fallback = end;
      // Prefer a pause in the latter half; otherwise keep small kana with their lead.
      while (end > start + CHUNK_LIMIT / 2 && !pause.test(chars[end - 1])) end--;
      if (end <= start + CHUNK_LIMIT / 2) end = fallback;
      while (end > start + 1 && dependent.test(chars[end])) end--;
    }
    parts.push(chars.slice(start, end).join(""));
    start = end;
  }
  return parts;
}
