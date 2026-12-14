import { getTokenizer } from "./vendor/kuromojin-3.1.0.mjs";

import { preparePaste } from "./mixed-input.mjs";

export const TEXT_LIMIT = 360;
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
    .normalize("NFC").replace(/．/gu, ".").trim()
    .replace(/ *[\r\n]+ */gu, "、").replace(/\s+/gu, " ");
}

export function kanaReading(value) {
  const text = normalizeInput(value);
  if ([...text].length > TEXT_LIMIT) throw new Error("読みが360文字を超えています。少し短くしてください。");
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
  const text = normalizeInput(preparePaste(value));
  if (!text) throw new Error("読ませたい日本語を入力してください。");
  if ([...text].length > TEXT_LIMIT) throw new Error("読みが長すぎます。文を分けてお試しください。");
  if (!needsDictionary(text)) return text;
  const tokenizer = await tokenizerLoader();
  return tokenizer.tokenize(text).map(spokenToken).join("");
}
