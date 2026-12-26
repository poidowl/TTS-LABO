/**
 * Lightweight zero-dictionary Japanese normalizer for Genesis Quickstart.
 * Converts half-width kana, katakana, common digits/Latin terms, and built-in
 * everyday kanji words into clean Hiragana/punctuation accepted by `kanaToMoras`.
 * Any unread kanji/symbol throws a clear error listing the exact character(s)
 * so nothing is ever silently dropped or hallucinated.
 */

export const DEFAULT_SENTENCE = "この声は録音からではなく規則表をもとに発声されています";
export const DEFAULT_SENTENCE_KANA = "このこえわ、ろくおんからでわなく、きそくひょうおもとに、はっせいされています。";

const WORD_REPLACEMENTS = [
  // Exact quickstart phrasing first
  ["この声は録音からではなく規則表をもとに発声されています", "このこえわ、ろくおんからでわなく、きそくひょうおもとに、はっせいされています"],
  ["この声は録音からではなく、規則表をもとに発声されています", "このこえわ、ろくおんからでわなく、きそくひょうおもとに、はっせいされています"],
  // Common multi-character words (longest first)
  ["人工知能", "じんこうちのう"],
  ["機械学習", "きかいがくしゅう"],
  ["研究開発", "けんきゅうかいはつ"],
  ["技術開発", "ぎじゅつかいはつ"],
  ["研究資金", "けんきゅうしきん"],
  ["音声合成", "おんせいごうせい"],
  ["こんにちは", "こんにちわ"],
  ["こんばんは", "こんばんわ"],
  ["ありがとう", "ありがとお"],
  ["おはよう", "おはよお"],
  ["研究員", "けんきゅういん"],
  ["研究所", "けんきゅうじょ"],
  ["規則表", "きそくひょう"],
  ["大丈夫", "だいじょおぶ"],
  ["周波数", "しゅうはすう"],
  ["無声化", "むせいか"],
  ["破裂音", "はれつおん"],
  ["摩擦音", "まさつおん"],
  ["美しい", "うつくしい"],
  ["美しく", "うつくしく"],
  ["楽しい", "たのしい"],
  ["楽しく", "たのしく"],
  ["嬉しい", "うれしい"],
  ["大きな", "おおきな"],
  ["小さな", "ちいさな"],
  ["花びら", "はなびら"],
  ["新しい", "あたらしい"],
  ["可愛い", "かわいい"],
  ["気持ち", "きもち"],
  ["優しい", "やさしい"],
  ["明るい", "あかるい"],
  ["日本語", "にほんご"],
  ["物語", "ものがたり"],
  ["本当", "ほんとお"],
  ["一緒", "いっしょ"],
  ["配信", "はいしん"],
  ["実験", "じっけん"],
  ["成功", "せいこお"],
  ["最高", "さいこお"],
  ["録音", "ろくおん"],
  ["規則", "きそく"],
  ["発声", "はっせい"],
  ["発見", "はっけん"],
  ["個性", "こせい"],
  ["倍音", "ばいおん"],
  ["位相", "いそう"],
  ["波形", "はけい"],
  ["音響", "おんきょう"],
  ["音韻", "おんいん"],
  ["日本", "にほん"],
  ["東京", "とうきょう"],
  ["世界", "せかい"],
  ["科学", "かがく"],
  ["技術", "ぎじゅつ"],
  ["研究", "けんきゅう"],
  ["開発", "かいはつ"],
  ["音楽", "おんがく"],
  ["歌声", "うたごえ"],
  ["青空", "あおぞら"],
  ["夜空", "よぞら"],
  ["太陽", "たいよう"],
  ["晴れ", "はれ"],
  ["電車", "でんしゃ"],
  ["学校", "がっこう"],
  ["先生", "せんせい"],
  ["友達", "ともだち"],
  ["家族", "かぞく"],
  ["今日", "きょう"],
  ["明日", "あした"],
  ["昨日", "きのう"],
  ["天気", "てんき"],
  ["元気", "げんき"],
  ["言葉", "ことば"],
  ["時間", "じかん"],
  ["自然", "しぜん"],
  ["人間", "にんげん"],
  ["静か", "しずか"],
  ["子音", "しいん"],
  ["母音", "ぼいん"],
  ["発音", "はつおん"],
  ["少し", "すこし"],
  ["桜", "さくら"],
  ["風", "かぜ"],
  ["空", "そら"],
  ["海", "うみ"],
  ["雨", "あめ"],
  ["星", "ほし"],
  ["光", "ひかり"],
  ["心", "こころ"],
  ["夢", "ゆめ"],
  ["花", "はな"],
  ["月", "つき"],
  ["山", "やま"],
  ["川", "かわ"],
  ["雪", "ゆき"],
  ["水", "みず"],
  ["猫", "ねこ"],
  ["犬", "いぬ"],
  ["鳥", "とり"],
  ["春", "はる"],
  ["夏", "なつ"],
  ["秋", "あき"],
  ["冬", "ふゆ"],
  ["朝", "あさ"],
  ["昼", "ひる"],
  ["夜", "よる"],
  ["今", "いま"],
  ["器", "うつわ"],
  ["声", "こえ"],
  ["音", "おと"],
  ["耳", "みみ"],
  ["私", "わたし"],
  ["僕", "ぼく"],
  ["君", "きみ"],
  ["皆", "みんな"],
  ["話", "はなし"],
];

const LATIN_REPLACEMENTS = [
  [/genesis/giu, "じぇねしす"],
  [/akina/giu, "あきな"],
  [/mimi/giu, "みみ"],
  [/fs01/giu, "えふえすぜろわん"],
  [/dm02/giu, "でぃーえむぜろつー"],
  [/tts/giu, "てぃーてぃーえす"],
  [/dsp/giu, "でぃーえすぴー"],
  [/cpu/giu, "しーぴーゆー"],
  [/cli/giu, "しーえるあい"],
  [/api/giu, "えーぴーあい"],
  [/wav/giu, "わぶ"],
  [/json/giu, "じぇいそん"],
  [/koe/giu, "こえ"],
  [/kb/giu, "きろばいと"],
  [/mb/giu, "めがばいと"],
  [/hz/giu, "へるつ"],
];

const DIGIT_MAP = ["ぜろ", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];

function numberToKana(numStr) {
  const n = Number(numStr);
  if (!Number.isFinite(n) || n < 0 || n > 9999) {
    return [...numStr].map((d) => DIGIT_MAP[Number(d)] ?? d).join("");
  }
  if (n === 0) return "ぜろ";
  let rem = n;
  const parts = [];
  const thousands = Math.floor(rem / 1000);
  if (thousands) {
    parts.push(thousands === 1 ? "せん" : thousands === 3 ? "さんぜん" : thousands === 8 ? "はっせん" : `${DIGIT_MAP[thousands]}せん`);
    rem %= 1000;
  }
  const hundreds = Math.floor(rem / 100);
  if (hundreds) {
    parts.push(hundreds === 1 ? "ひゃく" : hundreds === 3 ? "さんびゃく" : hundreds === 6 ? "ろっぴゃく" : hundreds === 8 ? "はっぴゃく" : `${DIGIT_MAP[hundreds]}ひゃく`);
    rem %= 100;
  }
  const tens = Math.floor(rem / 10);
  if (tens) {
    parts.push(tens === 1 ? "じゅう" : `${DIGIT_MAP[tens]}じゅう`);
    rem %= 10;
  }
  if (rem) parts.push(DIGIT_MAP[rem]);
  return parts.join("");
}

function normalizeSmallVowelAfterVowel(text) {
  return text.replace(/([あいうえお])([ぁぃぅぇぉ])/gu, (_, lead, small) => {
    const idx = "ぁぃぅぇぉ".indexOf(small);
    return lead + "あいうえお"[idx];
  });
}

function katakanaToHiragana(text) {
  return text.replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

function normalizeParentheses(text) {
  const pause = /[、。，,.！？!?・…()（）]/u;
  return text.replace(/ *[()（）] */gu, (match, i, all) => {
    const before = all[i - 1];
    const after = all[i + match.length];
    return !before || !after || pause.test(before) || pause.test(after) ? "" : "、";
  });
}

/**
 * Normalize Japanese text (kana, half-width kana, common words/digits/Latin)
 * into clean Hiragana + punctuation ready for `TrajectoryOp.fromKana` and `parseKanaSegments`.
 */
export function normalizeQuickstartText(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return DEFAULT_SENTENCE_KANA;

  let s = raw
    .replace(/[｡-ﾟ]+/gu, (chunk) => chunk.normalize("NFKC"))
    .normalize("NFKC")
    .replace(/(^|[\s、。,.!?()（）「」『』])'([^']+)'/gu, "$1$2")
    .replace(/[「」『』【】〈〉《》"“”]/gu, "")
    .replace(/[’ꜜ]/gu, "'")
    .replace(/…+/gu, "、")
    .replace(/！/gu, "!")
    .replace(/？/gu, "?")
    .replace(/．/gu, ".")
    .replace(/，/gu, "、")
    .replace(/ *[\r\n]+ */gu, "、")
    .replace(/\s+/gu, " ");

  s = normalizeParentheses(s);

  for (const [word, reading] of WORD_REPLACEMENTS) {
    if (s.includes(word)) s = s.split(word).join(reading);
  }
  for (const [re, reading] of LATIN_REPLACEMENTS) {
    s = s.replace(re, reading);
  }
  s = s.replace(/\d+/gu, (m) => numberToKana(m));
  s = katakanaToHiragana(s);
  s = normalizeSmallVowelAfterVowel(s);

  // Move accent marker after small yoon/vowel kana and drop invalid markers
  s = s
    .replace(/'([ゃゅょぁぃぅぇぉ])/gu, "$1'")
    .replace(/(?:^|(?<=[\s、。,.!?っ]))'+/gu, "")
    .replace(/'{2,}/gu, "'");

  // Common particle pronunciation adjustments (keeping regular lexical は/へ intact)
  s = s
    .replace(/(わたし|ぼく|きみ|これ|それ|あれ|ここ|そこ|あそこ|きょう|あした|きのう|こえ|おと|そら|あめ|かぜ|さくら)は/gu, "$1わ")
    .replace(/は([、。,.!?・\s]|$)/gu, "わ$1")
    .replace(/へ([、。,.!?・\s]|$)/gu, "え$1");

  // Clean unsupported decorative punctuation while keeping readable boundaries
  s = s.replace(/[・]+/gu, "、").replace(/、{2,}/gu, "、").trim();

  const unread = Array.from(new Set(s.match(/[^\p{Script=Hiragana}ー'、。,.!? ]/gu) ?? []));
  if (unread.length > 0) {
    throw new Error(
      `未対応の文字が含まれています (${unread.join(" ")})。かな（ひらがな・カタカナ）で入力してください。 / Unread character(s): ${unread.join(" ")}. Please pass kana.`,
    );
  }
  if (!/[\p{Script=Hiragana}]/u.test(s)) {
    throw new Error("発音できるかなが見つかりませんでした。 / No pronounceable kana found.");
  }
  return s;
}
