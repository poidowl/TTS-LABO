/**
 * Shared kana → phone guide used by carbon-eval and the sealed Jidou held-out harness.
 * This is a deterministic orthographic map, not a language model.
 */

export const KANA_PHONES = {
  "あ": ["a"], "い": ["i"], "う": ["u"], "え": ["e"], "お": ["o"],
  "か": ["k", "a"], "き": ["k", "i"], "く": ["k", "u"], "け": ["k", "e"], "こ": ["k", "o"],
  "が": ["g", "a"], "ぎ": ["g", "i"], "ぐ": ["g", "u"], "げ": ["g", "e"], "ご": ["g", "o"],
  "さ": ["s", "a"], "し": ["sh", "i"], "す": ["s", "u"], "せ": ["s", "e"], "そ": ["s", "o"],
  "ざ": ["z", "a"], "じ": ["j", "i"], "ず": ["z", "u"], "ぜ": ["z", "e"], "ぞ": ["z", "o"],
  "た": ["t", "a"], "ち": ["ch", "i"], "つ": ["ts", "u"], "て": ["t", "e"], "と": ["t", "o"],
  "だ": ["d", "a"], "ぢ": ["j", "i"], "づ": ["z", "u"], "で": ["d", "e"], "ど": ["d", "o"],
  "な": ["n", "a"], "に": ["n", "i"], "ぬ": ["n", "u"], "ね": ["n", "e"], "の": ["n", "o"],
  "は": ["h", "a"], "ひ": ["h", "i"], "ふ": ["f", "u"], "へ": ["h", "e"], "ほ": ["h", "o"],
  "ば": ["b", "a"], "び": ["b", "i"], "ぶ": ["b", "u"], "べ": ["b", "e"], "ぼ": ["b", "o"],
  "ぱ": ["p", "a"], "ぴ": ["p", "i"], "ぷ": ["p", "u"], "ぺ": ["p", "e"], "ぽ": ["p", "o"],
  "ま": ["m", "a"], "み": ["m", "i"], "む": ["m", "u"], "め": ["m", "e"], "も": ["m", "o"],
  "や": ["y", "a"], "ゆ": ["y", "u"], "よ": ["y", "o"],
  "ら": ["r", "a"], "り": ["r", "i"], "る": ["r", "u"], "れ": ["r", "e"], "ろ": ["r", "o"],
  "わ": ["w", "a"], "を": ["o"], "ん": ["N"], "っ": ["cl"],
  "きゃ": ["ky", "a"], "きゅ": ["ky", "u"], "きょ": ["ky", "o"],
  "ぎゃ": ["gy", "a"], "ぎゅ": ["gy", "u"], "ぎょ": ["gy", "o"],
  "しゃ": ["sh", "a"], "しゅ": ["sh", "u"], "しょ": ["sh", "o"],
  "じゃ": ["j", "a"], "じゅ": ["j", "u"], "じょ": ["j", "o"],
  "ちゃ": ["ch", "a"], "ちゅ": ["ch", "u"], "ちょ": ["ch", "o"],
  "にゃ": ["ny", "a"], "にゅ": ["ny", "u"], "にょ": ["ny", "o"],
  "ひゃ": ["hy", "a"], "ひゅ": ["hy", "u"], "ひょ": ["hy", "o"],
  "びゃ": ["by", "a"], "びゅ": ["by", "u"], "びょ": ["by", "o"],
  "ぴゃ": ["py", "a"], "ぴゅ": ["py", "u"], "ぴょ": ["py", "o"],
  "みゃ": ["my", "a"], "みゅ": ["my", "u"], "みょ": ["my", "o"],
  "りゃ": ["ry", "a"], "りゅ": ["ry", "u"], "りょ": ["ry", "o"],
};

const IGNORE_CHARS = new Set(" 、。，．！？!?「」『』・\t\r\n 　,.");

export function normalizeKana(s) {
  return [...(s || "")].filter((ch) => !IGNORE_CHARS.has(ch)).join("");
}

export function kanaToPhoneGuide(kana) {
  const phones = ["sil"];
  let i = 0;
  while (i < kana.length) {
    const ch = kana[i];
    if (" 、。，．！？!?「」『』・".includes(ch)) {
      if (phones[phones.length - 1] !== "pau" && phones[phones.length - 1] !== "sil") {
        phones.push("pau");
      }
      i++;
      continue;
    }
    const two = kana.slice(i, i + 2);
    if (KANA_PHONES[two]) {
      phones.push(...KANA_PHONES[two]);
      i += 2;
      continue;
    }
    if (ch === "ー" && phones.length > 1) {
      phones.push(phones[phones.length - 1]);
      i++;
      continue;
    }
    if (KANA_PHONES[ch]) phones.push(...KANA_PHONES[ch]);
    i++;
  }
  if (phones[phones.length - 1] === "pau") phones.pop();
  phones.push("sil");
  return phones;
}

export function contentPhones(phones) {
  return (phones || []).filter((p) => p !== "sil" && p !== "pau");
}
