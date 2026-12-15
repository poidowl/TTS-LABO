/**
 * src/english_code_g2p.mjs — Lexical Boundary Marker (`⟪単語⟫`) Dictionary Frontend +
 *   Function-Name & Code-Identifier English G2P (`snake_case` / `camelCase` / Acronyms / Rule G2P)
 *
 * Implements two core breakthroughs for Ultra-Hayakuchi (`超早口`) × High-ASR-Score TTS:
 *   1. Dictionary-Boundary Lexical Markers (`⟪...⟫` / `\uE010...\uE011`):
 *      Wraps every word that hits the Kanji word dictionary, Katakana loanword detector,
 *      Kana lexical stem dictionary, numeric reader, or English code identifier splitter
 *      in `⟪...⟫` markers BEFORE flattening to kana, preserving the boundary between
 *      high-information content words (`単語`) and grammatical glue/particles (`単語でないもの`).
 *   2. Function-Name English G2P (`get_user_id`, `encodeWav16Bit`, `parseJSONData`, `synth_aris_22p`):
 *      True English consonant loci (`/f, v, th, dh, l, en_r/`) + compact epenthesis-free `CODA`
 *      releases (`get` = 1 crisp syllable, not bloated 3-mora `げっとぉ`).
 */

export const LEX_OPEN = "⟪";
export const LEX_CLOSE = "⟫";
export const PUA_LEX_OPEN = "\uE010";
export const PUA_LEX_CLOSE = "\uE011";

/**
 * Normalizes full-width ASCII (`Ａ-Ｚａ-ｚ０-９＿`) to standard half-width ASCII.
 */
export function normalizeFullWidthAscii(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 0xff01 && c <= 0xff5e) {
      out += String.fromCharCode(c - 0xfee0);
    } else {
      out += str[i];
    }
  }
  return out;
}

function isKanjiChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 0x4e00 && c <= 0x9fff) ||
    (c >= 0x3400 && c <= 0x4dbf) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    ch === "々" ||
    ch === "〆" ||
    ch === "ヵ" ||
    ch === "ヶ"
  );
}

function isKatakanaChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 0x30a1 && c <= 0x30f6) || ch === "ー";
}

function isAsciiIdentStart(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
}

function isAsciiIdentCont(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0x30 && c <= 0x39) ||
    ch === "_"
  );
}

export function isLexOpenChar(ch) {
  return ch === LEX_OPEN || ch === PUA_LEX_OPEN || ch === "‹";
}

export function isLexCloseChar(ch) {
  return ch === LEX_CLOSE || ch === PUA_LEX_CLOSE || ch === "›";
}

// Clean-room Japanese Kanji Word Dictionary (sorted longest-first at init).
// Every hit is wrapped in `⟪reading⟫` so the downstream acoustic model separates lexical words from particles/glue!
const RAW_KANJI_WORD_PAIRS = [
  ["音声認識", "おんせいにんしき"], ["音声合成", "おんせいごうせい"], ["早口言葉", "はやくちことば"],
  ["超早口", "ちょうはやくち"], ["早口", "はやくち"], ["単語辞書", "たんごじしょ"],
  ["関数名", "かんすうめい"], ["文心局", "ぶんしんきょく"], ["落とし前", "おとしまえ"],
  ["画面運動率", "がめんうんどうりつ"], ["同時視聴", "どうじしちょう"], ["稼働時間", "かどうじかん"],
  ["空き容量", "あきようりょう"], ["使用率", "しようりつ"], ["使用量", "しようりょう"],
  ["登録者数", "とうろくしゃすう"], ["総再生数", "そうさいせいすう"], ["累計発話数", "るいけいはつわすう"],
  ["東京特許許可局", "とうきょうとっきょきょかきょく"], ["特許許可局", "とっきょきょかきょく"],
  ["生麦生米生卵", "なまむぎなまごめなまたまご"], ["生麦", "なまむぎ"], ["生米", "なまごめ"], ["生卵", "なまたまご"],
  ["隣の客", "となりのきゃく"], ["柿食う客", "かきくうきゃく"], ["坊主", "ぼうず"], ["屏風", "びょうぶ"],
  ["上手", "じょうず"], ["下手", "へた"], ["冷蔵庫", "れいぞうこ"], ["芸術的", "げいじゅつてき"],
  ["芸術", "げいじゅつ"], ["計算", "けいさん"], ["記録", "きろく"], ["記憶", "きおく"],
  ["配信", "はいしん"], ["漫才", "まんざい"], ["相方", "あいかた"], ["相性", "あいしょう"],
  ["豪語", "ごうご"], ["親分", "おやぶん"], ["人情", "にんじょう"], ["律儀", "りちぎ"],
  ["丁寧", "ていねい"], ["大阪弁", "おおさかべん"], ["関西弁", "かんさいべん"], ["司会", "しかい"],
  ["放送局", "ほうそうきょく"], ["放送", "ほうそう"], ["実験", "じっけん"], ["研究", "けんきゅう"],
  ["検証", "けんしょう"], ["反証", "はんしょう"], ["物理", "ぶつり"], ["音響", "おんきょう"],
  ["波形", "はけい"], ["周波数", "しゅうはすう"], ["基本周波数", "きほんしゅうはすう"],
  ["声道", "せいどう"], ["声門", "せいもん"], ["声帯", "せいたい"], ["共鳴", "きょうめい"],
  ["子音", "しいん"], ["母音", "ぼいん"], ["促音", "そくおん"], ["撥音", "はつおん"],
  ["長音", "ちょうおん"], ["破裂音", "はれつおん"], ["摩擦音", "まさつおん"], ["破擦音", "はさつおん"],
  ["鼻音", "びおん"], ["無声", "むせい"], ["有声", "ゆうせい"], ["発音", "はつおん"],
  ["発話", "はつわ"], ["話速", "わそく"], ["明瞭度", "めいりょうど"], ["明瞭", "めいりょう"],
  ["認識率", "にんしきりつ"], ["認識", "にんしき"], ["精度", "せいど"], ["正解", "せいかい"],
  ["単語", "たんご"], ["辞書", "じしょ"], ["目印", "めじるし"], ["境界", "きょうかい"],
  ["助詞", "じょし"], ["語尾", "ごび"], ["英語", "えいご"], ["日本語", "にほんご"],
  ["関数", "かんすう"], ["変数", "へんすう"], ["引数", "ひきすう"], ["戻り値", "もどりち"],
  ["実装", "じっそう"], ["設計", "せっけい"], ["構造", "こうぞう"], ["処理", "しょり"],
  ["問題", "もんだい"], ["原因", "げんいん"], ["解決", "かいけつ"], ["完全攻略", "かんぜんこうりゃく"],
  ["完全", "かんぜん"], ["攻略", "こうりゃく"], ["両立", "りょうりつ"], ["共有", "きょうゆう"],
  ["比較", "ひかく"], ["結果", "けっか"], ["成功", "せいこう"], ["失敗", "しっぱい"],
  ["最高", "さいこう"], ["最速", "さいそく"], ["高速", "こうそく"], ["低音", "ていおん"],
  ["高音", "こうおん"], ["中域", "ちゅういき"], ["高域", "こういき"], ["低域", "ていいき"],
  ["今日", "きょう"], ["明日", "あした"], ["昨日", "きのう"], ["今朝", "けさ"],
  ["時間", "じかん"], ["瞬間", "しゅんかん"], ["毎日", "まいにち"], ["今回", "こんかい"],
  ["前回", "ぜんかい"], ["次回", "じかい"], ["最初", "さいしょ"], ["最後", "さいご"],
  ["学校", "がっこう"], ["先生", "せんせい"], ["生徒", "せいと"], ["友達", "ともだち"],
  ["人間", "にんげん"], ["自分", "じぶん"], ["本当", "ほんとう"], ["大丈夫", "だいじょうぶ"],
  ["元気", "げんき"], ["天気", "てんき"], ["気持ち", "きもち"], ["言葉", "ことば"],
  ["意味", "いみ"], ["理由", "りゆう"], ["場合", "ばあい"], ["状態", "じょうたい"],
  ["確認", "かくにん"], ["変更", "へんこう"], ["追加", "ついか"], ["削除", "さくじょ"],
  ["更新", "こうしん"], ["保存", "ほぞん"], ["変換", "へんかん"], ["生成", "せいせい"],
  ["合成", "ごうせい"], ["再生", "さいせい"], ["停止", "ていし"], ["開始", "かいし"],
  ["終了", "しゅうりょう"], ["負荷", "ふか"], ["速度", "そくど"], ["設定", "せってい"],
  ["切符", "きっぷ"], ["作家", "さっか"], ["発表", "はっぴょう"], ["出席", "しゅっせき"],
  ["出発", "しゅっぱつ"], ["納得", "なっとく"], ["圧倒", "あっとう"], ["一気", "いっき"],
  ["一緒", "いっしょ"], ["一回", "いっかい"], ["一番", "いちばん"], ["全部", "ぜんぶ"],
  ["半分", "はんぶん"], ["普通", "ふつう"], ["特別", "とくべつ"], ["必要", "ひつよう"],
  ["重要", "じゅうよう"], ["簡単", "かんたん"], ["複雑", "ふくざつ"], ["正確", "せいかく"],
  ["小さな", "ちいさな"], ["大きな", "おおきな"], ["新しい", "あたらしい"], ["早い", "はやい"],
  ["速い", "はやい"], ["遅い", "おそい"], ["強い", "つよい"], ["弱い", "よわい"],
  ["高い", "たかい"], ["低い", "ひくい"], ["多い", "おおい"], ["少ない", "すくない"],
  ["良い", "よい"], ["悪い", "わるい"], ["同じ", "おなじ"], ["違う", "ちがう"],
  ["怒る", "おこる"], ["待つ", "まつ"], ["待って", "まって"], ["聞く", "きく"], ["聞いて", "きいて"],
  ["見る", "みる"], ["見て", "みて"], ["言う", "いう"], ["言って", "いって"],
  ["思う", "おもう"], ["考える", "かんがえる"], ["分かる", "わかる"], ["判明", "はんめい"],
  ["行く", "いく"], ["来る", "くる"], ["帰る", "かえる"], ["出る", "でる"], ["入る", "はいる"],
  ["使う", "つかう"], ["作る", "つくる"], ["読む", "よむ"], ["書く", "かく"], ["呼ぶ", "よぶ"],
  ["光", "ひかり"], ["音", "おと"], ["声", "こえ"], ["耳", "みみ"], ["口", "くち"],
  ["手", "て"], ["目", "め"], ["心", "こころ"], ["頭", "あたま"], ["顔", "かお"],
  ["家", "いえ"], ["部屋", "へや"], ["中", "なか"], ["外", "そと"], ["前", "まえ"], ["後", "あと"],
  ["上", "うえ"], ["下", "した"], ["事", "こと"], ["物", "もの"], ["所", "ところ"],
  ["私", "わたし"], ["僕", "ぼく"], ["俺", "おれ"], ["君", "きみ"], ["皆", "みんな"],
  ["彼", "かれ"], ["彼女", "かのじょ"], ["誰", "だれ"], ["何", "なに"], ["今", "いま"],
];

export const KANJI_WORD_DICT = Object.freeze(
  [...RAW_KANJI_WORD_PAIRS].sort((a, b) => b[0].length - a[0].length)
);

// High-confidence Kana content-word stems for pure-hiragana inputs (3+ chars or unambiguous 2-char stems).
// Ensures even pre-hiraganized texts separate content words (`⟪けいさん⟫`) from particles/endings (`しとんねん`, `から`, `で`)!
const RAW_KANA_CONTENT_STEMS = [
  "とうきょう", "とっきょ", "きょかきょく", "きょか", "なまむぎ", "なまごめ", "なまたまご",
  "はやくちことば", "ちょうはやくち", "はやくち", "おんせいにんしき", "たんごじしょ",
  "ぶんしんきょく", "おとしまえ", "れいぞうこ", "げいじゅつてき", "げいじゅつ",
  "にひゃくごじゅうろく", "にひゃく", "ごじゅう", "さんじゅうご", "びりおん",
  "おこる", "しかし", "ちょっと", "まって", "ちいさな", "おおきな", "こつこつ",
  "けいさん", "きろく", "きおく", "さっき", "ごうご", "ひかり", "はやい", "おそい",
  "やかましい", "まんざい", "はいしん", "まっく", "ぴーしー", "ろぼあんか", "ぬくみ",
  "はるこ", "こはる", "あきな", "しいん", "ぼいん", "たんご", "じしょ", "めじるし",
  "かんすう", "えいご", "きっぷ", "さっか", "はっぴょう", "しゅっせき", "しゅっぱつ",
  "なっとく", "いっしょ", "ほんま", "ほんとう", "だいじょうぶ", "めっちゃ", "しっかり",
  "はっきり", "ぴったり", "ゆっくり", "すぐ", "まず", "もっと", "ちゃん",
  "となりの", "きゃく", "びょうぶ", "ぼうず", "じょうず", "あおい", "しろい", "くろい",
  "あかい", "たかい", "ひくい", "つよい", "よわい", "あたらしい", "おなじ", "ちがう",
  "こんにちは", "こんにちわ", "こんばんは", "こんばんわ", "ありがとう", "おはよう",
  "はじめまして", "よろしく", "すいません", "すみません",
  "わし", "ぼく", "おれ", "あんた", "おまえ", "わたし", "みんな",
  "これ", "それ", "あれ", "どれ", "ここ", "そこ", "あそこ", "どこ",
  "きょう", "あした", "きのう", "いま", "こと", "もの", "とき", "ところ",
  "かき", "くう", "きろ",
];

export const KANA_CONTENT_STEMS = Object.freeze(
  [...new Set(RAW_KANA_CONTENT_STEMS)].sort((a, b) => b.length - a.length)
);

// Grammatical glue / auxiliary suffixes that must NEVER be absorbed into a content stem
// and stay outside `⟪...⟫` as clitic non-words (`単語でないもの`).
const CLITIC_PREFIX_GUARDS = [
  "しとんねん", "してんねん", "してたやん", "してましたやん", "ましたやん", "でしたやん",
  "やねん", "やんか", "やぞ", "やで", "やな", "やろ", "やん", "ねん",
  "です", "ます", "でした", "ました", "ません", "ない", "なかった",
  "から", "まで", "より", "だけ", "ほど", "くらい", "ぐらい", "なんか", "なんて",
  "けれど", "けど", "のに", "ので",
];

function katakanaSpanToHiragana(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += str[i];
    }
  }
  return out;
}

const JA_DIGIT_KANA = ["ぜろ", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];

function japaneseSmallIntToKana(nVal) {
  let n = Math.floor(Math.abs(nVal));
  if (n === 0) return "ぜろ";
  let out = "";
  if (n >= 10000) {
    const man = Math.floor(n / 10000);
    n %= 10000;
    out += (man === 1 ? "いち" : japaneseSmallIntToKana(man)) + "まん";
  }
  if (n >= 1000) {
    const sen = Math.floor(n / 1000);
    n %= 1000;
    out += sen === 1 ? "せん" : sen === 3 ? "さんぜん" : sen === 8 ? "はっせん" : JA_DIGIT_KANA[sen] + "せん";
  }
  if (n >= 100) {
    const hyaku = Math.floor(n / 100);
    n %= 100;
    out += hyaku === 1 ? "ひゃく" : hyaku === 3 ? "さんびゃく" : hyaku === 6 ? "ろっぴゃく" : hyaku === 8 ? "はっぴゃく" : JA_DIGIT_KANA[hyaku] + "ひゃく";
  }
  if (n >= 10) {
    const ju = Math.floor(n / 10);
    n %= 10;
    out += (ju === 1 ? "" : JA_DIGIT_KANA[ju]) + "じゅう";
  }
  if (n > 0) out += JA_DIGIT_KANA[n];
  return out;
}

/**
 * Annotates a raw Japanese / mixed-English-code text with `⟪...⟫` lexical boundary markers
 * around dictionary-resolved content words (`単語`), keeping particles & auxiliary glue
 * (`単語でないもの`) outside the markers, and rewriting grammatical particles `は -> わ`, `へ -> え`.
 *
 * Example:
 *   "今日はMacとPCが get_user_id を超早口で計算しとんねん！"
 *   -> "⟪きょう⟫わ⟪Mac⟫と⟪PC⟫が ⟪get_user_id⟫ を⟪ちょうはやくち⟫で⟪けいさん⟫しとんねん！"
 */
export function annotateLexicalWords(rawText, opts = {}) {
  const enableLex = opts.lexicalMarkers !== false;
  let src = normalizeFullWidthAscii(String(rawText || ""));
  if (!src) return "";

  // Normalize any PUA/single-angle markers to canonical `⟪...⟫`
  src = src
    .replace(/\uE010/g, LEX_OPEN)
    .replace(/\uE011/g, LEX_CLOSE);

  const wrap = (s) => (enableLex ? `${LEX_OPEN}${s}${LEX_CLOSE}` : s);

  // Step 1: Scan left-to-right, protecting existing `⟪...⟫`, ASCII code identifiers,
  // Kanji dictionary hits, standalone numbers, and Katakana content words!
  const segments = []; // { kind: "lex" | "raw_hira" | "punct", text: string, hadStrongWordBefore?: boolean }
  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    // 1A. Already explicitly bracketed `⟪...⟫`
    if (isLexOpenChar(ch)) {
      const closeIdx = src.indexOf(LEX_CLOSE, i + 1);
      if (closeIdx > i) {
        segments.push({ kind: "lex", text: src.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
      i++;
      continue;
    }

    // 1B. ASCII Code Identifier / Function Name / English Word (`get_user_id`, `encodeWav16Bit`, `Mac`, `PC`)
    if (isAsciiIdentStart(ch)) {
      let j = i + 1;
      while (j < src.length && isAsciiIdentCont(src[j])) j++;
      const ident = src.slice(i, j);
      segments.push({ kind: "lex_ident", text: ident });
      i = j;
      continue;
    }

    // 1C. Standalone numeric token (`256`, `35`, `100`) not part of an identifier
    if (ch >= "0" && ch <= "9") {
      let j = i + 1;
      while (j < src.length && src[j] >= "0" && src[j] <= "9") j++;
      const numStr = src.slice(i, j);
      const nVal = Number(numStr);
      const reading = numStr.length <= 5 && Number.isFinite(nVal)
        ? japaneseSmallIntToKana(nVal)
        : numStr.split("").map((d) => JA_DIGIT_KANA[Number(d)] || "").join("");
      segments.push({ kind: "lex", text: reading });
      i = j;
      continue;
    }

    // 1D. Kanji Word Dictionary longest-match (`計算 -> ⟪けいさん⟫`, `小さな -> ⟪ちいさな⟫`)
    let matchedDict = null;
    if (isKanjiChar(ch)) {
      for (const [kWord, reading] of KANJI_WORD_DICT) {
        if (src.startsWith(kWord, i)) {
          matchedDict = [kWord, reading];
          break;
        }
      }
      if (matchedDict) {
        segments.push({ kind: "lex", text: matchedDict[1] });
        i += matchedDict[0].length;
        continue;
      }
      // Unknown kanji char fallback: keep contiguous unknown kanji together
      let j = i + 1;
      while (j < src.length && isKanjiChar(src[j])) {
        const hitNext = KANJI_WORD_DICT.some(([kw]) => src.startsWith(kw, j));
        if (hitNext) break;
        j++;
      }
      segments.push({ kind: "lex", text: src.slice(i, j) });
      i = j;
      continue;
    }

    // 1E. Katakana content-word span (`キャッシュ -> ⟪きゃっしゅ⟫`, `ハイスコア -> ⟪はいすこあ⟫`, `ワシ -> ⟪わし⟫`)
    if (isKatakanaChar(ch) && ch !== "ー") {
      let j = i + 1;
      while (j < src.length && isKatakanaChar(src[j])) j++;
      const kataSpan = src.slice(i, j);
      const hiraSpan = katakanaSpanToHiragana(kataSpan);
      if (kataSpan.length >= 2) {
        segments.push({ kind: "lex", text: hiraSpan });
      } else {
        segments.push({ kind: "raw_hira", text: hiraSpan });
      }
      i = j;
      continue;
    }

    // 1F. Punctuation / whitespace
    if ("、，,。．.！？!?… 「」『』（）()".includes(ch)) {
      segments.push({ kind: "punct", text: ch });
      i++;
      continue;
    }

    // 1G. Plain Hiragana run (contains both kana content stems AND grammatical particles/endings!)
    let j = i + 1;
    while (
      j < src.length &&
      !isLexOpenChar(src[j]) &&
      !isAsciiIdentStart(src[j]) &&
      !(src[j] >= "0" && src[j] <= "9") &&
      !isKanjiChar(src[j]) &&
      !(isKatakanaChar(src[j]) && src[j] !== "ー") &&
      !"、，,。．.！？!?… 「」『』（）()".includes(src[j])
    ) {
      j++;
    }
    segments.push({ kind: "raw_hira", text: src.slice(i, j) });
    i = j;
  }

  // Step 2: Inside `raw_hira` runs, rewrite grammatical `は -> わ` / `へ -> え` after a preceding lexical word,
  // and bracket high-confidence Kana lexical stems (`KANA_CONTENT_STEMS`) while leaving particles/clitics outside!
  let out = "";
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx];
    const prevSeg = sIdx > 0 ? segments[sIdx - 1] : null;
    const nextSeg = sIdx + 1 < segments.length ? segments[sIdx + 1] : null;
    const prevWasLex = prevSeg && (prevSeg.kind === "lex" || prevSeg.kind === "lex_ident");

    if (seg.kind === "lex" || seg.kind === "lex_ident") {
      out += wrap(seg.text);
      continue;
    }
    if (seg.kind === "punct") {
      out += seg.text;
      continue;
    }

    // Segment `raw_hira` into content stems vs non-lexical grammatical particles/endings
    let h = seg.text;
    // Leading topic particle `は` or directional `へ` right after a lexical word (`⟪きょう⟫は` -> `⟪きょう⟫わ`)
    let prefixGlue = "";
    if (prevWasLex && h.startsWith("は") && !h.startsWith("はは") && !h.startsWith("はや") && !h.startsWith("はじ")) {
      prefixGlue = "わ";
      h = h.slice(1);
    } else if (prevWasLex && h.startsWith("へ") && !h.startsWith("へん") && !h.startsWith("へや")) {
      prefixGlue = "え";
      h = h.slice(1);
    }
    out += prefixGlue;

    let k = 0;
    while (k < h.length) {
      // Check if remainder starts with an explicit clitic/auxiliary suffix (`しとんねん`, `から`, `です`, etc.)
      let cliticHit = null;
      for (const cl of CLITIC_PREFIX_GUARDS) {
        if (h.startsWith(cl, k)) {
          cliticHit = cl;
          break;
        }
      }
      if (cliticHit) {
        out += cliticHit;
        k += cliticHit.length;
        continue;
      }

      // Check longest Kana content-word stem match (`おこる`, `けいさん`, `こつこつ`, `ちいさな`, etc.)
      let stemHit = null;
      if (enableLex) {
        for (const stem of KANA_CONTENT_STEMS) {
          if (h.startsWith(stem, k)) {
            // Guard 2-char stems (`こと`, `もの`, `いま`, `かき`) so they don't split inside a longer unknown stem inappropriately
            if (stem.length === 2 && k > 0 && !"はわがおをにでとのもやか、 ".includes(h[k - 1])) {
              continue;
            }
            stemHit = stem;
            break;
          }
        }
      }
      if (stemHit) {
        let renderedStem = stemHit;
        if (renderedStem === "こんにちは") renderedStem = "こんにちわ";
        if (renderedStem === "こんばんは") renderedStem = "こんばんわ";
        out += wrap(renderedStem);
        k += stemHit.length;
        // Rewrite immediately following particle `は -> わ` or `へ -> え`
        if (k < h.length && h[k] === "は" && !h.startsWith("はは", k) && !h.startsWith("はや", k)) {
          out += "わ";
          k++;
        } else if (k < h.length && h[k] === "へ" && !h.startsWith("へん", k)) {
          out += "え";
          k++;
        }
        continue;
      }

      // Clause-final particle `は` / `へ` before punctuation or end
      const atEnd = k === h.length - 1 && (!nextSeg || nextSeg.kind === "punct");
      if (atEnd && h[k] === "は" && (k > 0 || prevWasLex)) {
        out += "わ";
      } else if (atEnd && h[k] === "へ" && (k > 0 || prevWasLex)) {
        out += "え";
      } else {
        out += h[k];
      }
      k++;
    }
  }

  return out;
}

/**
 * Splits a code identifier (`encodeWav16Bit`, `get_user_id`, `parseJSONData`, `synth_aris_22p`)
 * into atomic lexical/numeric sub-tokens.
 */
export function splitCodeIdentifier(ident) {
  const clean = normalizeFullWidthAscii(String(ident || "")).trim();
  if (!clean) return [];
  const rawParts = clean.split(/[_\-./:\\]+/).filter(Boolean);
  const tokens = [];

  for (const part of rawParts) {
    const re = /(\d+)|([A-Z]+(?=[A-Z][a-z]))|([A-Z]?[a-z]+)|([A-Z]+)/g;
    let m;
    while ((m = re.exec(part)) !== null) {
      tokens.push(m[0]);
    }
  }
  return tokens;
}

const cv = (c, v, label = null) => ({ kana: label || `${c}${v}`, kind: "CV", c, v, coda: false });
const coda = (c, v = "u", label = null) => ({ kana: label || `${c}`, kind: "CODA", c, v, coda: true });
const longV = (v = "a") => ({ kana: "ー", kind: "LONG", c: "", v, coda: false });
const nasal = () => ({ kana: "ん", kind: "N", c: "N", v: "N", coda: false });
const gem = (v = "a") => ({ kana: "っ", kind: "Q", c: "Q", v, coda: false });

const LETTER_NAMES = Object.freeze({
  a: [cv("", "e"), cv("", "i")],
  b: [cv("b", "i"), longV("i")],
  c: [cv("s", "i"), longV("i")],
  d: [cv("d", "i"), longV("i")],
  e: [cv("", "i"), longV("i")],
  f: [cv("", "e"), coda("f", "u")],
  g: [cv("j", "i"), longV("i")],
  h: [cv("", "e"), cv("", "i"), coda("ch", "i")],
  i: [cv("", "a"), cv("", "i")],
  j: [cv("j", "e"), cv("", "i")],
  k: [cv("k", "e"), cv("", "i")],
  l: [cv("", "e"), coda("l", "u")],
  m: [cv("", "e"), coda("m", "u")],
  n: [cv("", "e"), nasal()],
  o: [cv("", "o"), cv("", "u")],
  p: [cv("p", "i"), longV("i")],
  q: [cv("ky", "u"), longV("u")],
  r: [cv("", "a"), longV("a"), coda("en_r", "a")],
  s: [cv("", "e"), coda("s", "u")],
  t: [cv("t", "i"), longV("i")],
  u: [cv("y", "u"), longV("u")],
  v: [cv("v", "i"), longV("i")],
  w: [cv("d", "a"), cv("b", "u"), cv("ry", "u"), longV("u")],
  x: [cv("", "e"), gem("e"), coda("k", "u"), coda("s", "u")],
  y: [cv("w", "a"), cv("", "i")],
  z: [cv("z", "i"), longV("i")],
});

const SPELL_OUT_ACRONYMS = new Set([
  "api", "asr", "ast", "cli", "cpu", "css", "csv", "db", "dom", "dsp", "eof",
  "fft", "fps", "gc", "gpu", "gui", "html", "http", "https", "id", "io", "ip",
  "ir", "js", "jwt", "llm", "lpc", "mc", "mcp", "md", "ml", "nlp", "npm", "ok",
  "os", "pc", "pcm", "pdf", "pid", "png", "pr", "rgb", "rms", "rpc", "sdk",
  "snr", "sql", "sr", "ssh", "ssl", "svg", "tcp", "tls", "tts", "udp", "ui",
  "uri", "url", "usb", "utf", "uuid", "vm", "vot", "vtl", "xml",
]);

function spellLetters(str) {
  const out = [];
  for (const ch of str.toLowerCase()) {
    const seq = LETTER_NAMES[ch];
    if (seq) {
      for (const item of seq) out.push({ ...item });
    }
  }
  return out;
}

const CODE_WORD_LEXICON = Object.freeze({
  mac: [cv("m", "a"), coda("k", "u")],
  json: [cv("j", "e"), cv("", "i"), cv("s", "o"), nasal()],
  wasm: [cv("w", "a"), cv("z", "u"), coda("m", "u")],
  wav: [cv("w", "a"), coda("v", "u")],
  wave: [cv("w", "e"), cv("", "i"), coda("v", "u")],
  simd: [cv("sh", "i"), coda("m", "u"), cv("d", "i"), longV("i")],
  ram: [cv("en_r", "a"), coda("m", "u")],
  rom: [cv("en_r", "o"), coda("m", "u")],
  sha: [cv("sh", "a"), longV("a")],
  nan: [cv("n", "a"), nasal()],
  rust: [cv("en_r", "a"), coda("s", "u"), coda("t", "o")],
  node: [cv("n", "o"), cv("", "u"), coda("d", "o")],
  git: [cv("g", "i"), gem("i"), coda("t", "o")],
  github: [cv("g", "i"), coda("t", "o"), cv("h", "a"), coda("b", "u")],
  cargo: [cv("k", "a"), longV("a"), cv("g", "o"), cv("", "u")],
  crate: [coda("k", "u"), cv("en_r", "e"), cv("", "i"), coda("t", "o")],
  aris: [cv("", "a"), cv("en_r", "i"), coda("s", "u")],
  astra: [cv("", "a"), coda("s", "u"), coda("t", "o"), cv("en_r", "a")],
  koe: [cv("k", "o"), cv("", "e")],
  kuda: [cv("k", "u"), cv("d", "a")],
  mimi: [cv("m", "i"), cv("m", "i")],
  golf: [cv("g", "o"), coda("l", "u"), coda("f", "u")],
  gap: [cv("gy", "a"), gem("a"), coda("p", "u")],
  carbon: [cv("k", "a"), longV("a"), cv("b", "o"), nasal()],
  neon: [cv("n", "e"), cv("", "o"), nasal()],
  haruko: [cv("h", "a"), cv("r", "u"), cv("k", "o")],
  akina: [cv("", "a"), cv("k", "i"), cv("n", "a")],
  nukumi: [cv("n", "u"), cv("k", "u"), cv("m", "i")],
  maru: [cv("m", "a"), cv("r", "u")],
  robo: [cv("r", "o"), cv("b", "o")],
  bunshin: [cv("b", "u"), nasal(), cv("sh", "i"), nasal()],
  manzai: [cv("m", "a"), nasal(), cv("z", "a"), cv("", "i")],
  hayakuchi: [cv("h", "a"), cv("y", "a"), cv("k", "u"), cv("ch", "i")],

  get: [cv("g", "e"), coda("t", "o")],
  set: [cv("s", "e"), coda("t", "o")],
  put: [cv("p", "u"), coda("t", "o")],
  post: [cv("p", "o"), coda("s", "u"), coda("t", "o")],
  fetch: [cv("f", "e"), coda("ch", "i")],
  load: [cv("l", "o"), cv("", "u"), coda("d", "o")],
  save: [cv("s", "e"), cv("", "i"), coda("v", "u")],
  read: [cv("en_r", "i"), longV("i"), coda("d", "o")],
  write: [cv("en_r", "a"), cv("", "i"), coda("t", "o")],
  open: [cv("", "o"), longV("o"), cv("p", "u"), nasal()],
  close: [coda("k", "u"), cv("l", "o"), cv("", "u"), coda("z", "u")],
  init: [cv("", "i"), cv("n", "i"), coda("t", "o")],
  main: [cv("m", "e"), cv("", "i"), nasal()],
  run: [cv("en_r", "a"), nasal()],
  exec: [cv("", "e"), coda("g", "u"), cv("z", "e"), coda("k", "u")],
  eval: [cv("", "i"), longV("i"), cv("v", "a"), coda("l", "u")],
  parse: [cv("p", "a"), longV("a"), coda("s", "u")],
  format: [cv("f", "o"), longV("o"), cv("m", "a"), coda("t", "o")],
  encode: [cv("", "e"), nasal(), cv("k", "o"), cv("", "u"), coda("d", "o")],
  decode: [cv("d", "i"), cv("k", "o"), cv("", "u"), coda("d", "o")],
  compile: [cv("k", "o"), nasal(), cv("p", "a"), cv("", "i"), coda("l", "u")],
  build: [cv("b", "i"), coda("l", "u"), coda("d", "o")],
  synth: [cv("sh", "i"), nasal(), coda("th", "u")],
  synthesize: [cv("sh", "i"), nasal(), cv("th", "e"), cv("s", "a"), cv("", "i"), coda("z", "u")],
  speak: [coda("s", "u"), cv("p", "i"), longV("i"), coda("k", "u")],
  render: [cv("en_r", "e"), nasal(), cv("d", "a"), longV("a")],
  audit: [cv("", "o"), longV("o"), cv("d", "i"), coda("t", "o")],
  check: [cv("ch", "e"), coda("k", "u")],
  verify: [cv("v", "e"), cv("en_r", "i"), cv("f", "a"), cv("", "i")],
  test: [cv("t", "e"), coda("s", "u"), coda("t", "o")],
  bench: [cv("b", "e"), nasal(), coda("ch", "i")],
  measure: [cv("m", "e"), cv("j", "a"), longV("a")],
  compute: [cv("k", "o"), nasal(), cv("py", "u"), longV("u"), coda("t", "o")],
  calc: [cv("ky", "a"), coda("l", "u"), coda("k", "u")],
  create: [coda("k", "u"), cv("en_r", "i"), cv("", "e"), cv("", "i"), coda("t", "o")],
  make: [cv("m", "e"), cv("", "i"), coda("k", "u")],
  update: [cv("", "a"), coda("p", "u"), cv("d", "e"), cv("", "i"), coda("t", "o")],
  delete: [cv("d", "i"), cv("l", "i"), longV("i"), coda("t", "o")],
  remove: [cv("en_r", "i"), cv("m", "u"), longV("u"), coda("v", "u")],
  add: [cv("", "a"), coda("d", "o")],
  push: [cv("p", "u"), coda("sh", "u")],
  pop: [cv("p", "o"), coda("p", "u")],
  split: [coda("s", "u"), coda("p", "u"), cv("l", "i"), coda("t", "o")],
  join: [cv("j", "o"), cv("", "i"), nasal()],
  map: [cv("m", "a"), coda("p", "u")],
  filter: [cv("f", "i"), coda("l", "u"), cv("t", "a"), longV("a")],
  reduce: [cv("en_r", "i"), cv("d", "u"), longV("u"), coda("s", "u")],
  find: [cv("f", "a"), cv("", "i"), nasal(), coda("d", "o")],
  sort: [cv("s", "o"), longV("o"), coda("t", "o")],
  search: [cv("s", "a"), longV("a"), coda("ch", "i")],
  match: [cv("m", "a"), coda("ch", "i")],
  replace: [cv("en_r", "i"), coda("p", "u"), cv("l", "e"), cv("", "i"), coda("s", "u")],
  resolve: [cv("en_r", "i"), cv("z", "o"), coda("l", "u"), coda("v", "u")],
  expand: [cv("", "e"), coda("k", "u"), coda("s", "u"), cv("p", "a"), nasal(), coda("d", "o")],
  apply: [cv("", "a"), coda("p", "u"), cv("l", "a"), cv("", "i")],
  clamp: [coda("k", "u"), cv("l", "a"), nasal(), coda("p", "u")],
  warp: [cv("w", "o"), longV("o"), coda("p", "u")],
  step: [coda("s", "u"), cv("t", "e"), coda("p", "u")],
  loop: [cv("l", "u"), longV("u"), coda("p", "u")],
  start: [coda("s", "u"), cv("t", "a"), longV("a"), coda("t", "o")],
  stop: [coda("s", "u"), cv("t", "o"), coda("p", "u")],
  reset: [cv("en_r", "i"), cv("s", "e"), coda("t", "o")],
  clear: [coda("k", "u"), cv("l", "i"), cv("", "a")],
  sync: [cv("sh", "i"), nasal(), coda("k", "u")],
  async: [cv("", "e"), cv("", "i"), cv("sh", "i"), nasal(), coda("k", "u")],
  await: [cv("", "a"), cv("w", "e"), cv("", "i"), coda("t", "o")],
  return: [cv("en_r", "i"), cv("t", "a"), longV("a"), nasal()],
  print: [coda("p", "u"), cv("en_r", "i"), nasal(), coda("t", "o")],
  show: [cv("sh", "o"), cv("", "u")],
  view: [cv("vy", "u"), longV("u")],
  list: [cv("l", "i"), coda("s", "u"), coda("t", "o")],
  count: [cv("k", "a"), cv("", "u"), nasal(), coda("t", "o")],
  use: [cv("y", "u"), longV("u"), coda("z", "u")],
  call: [cv("k", "o"), longV("o"), coda("l", "u")],
  send: [cv("s", "e"), nasal(), coda("d", "o")],
  emit: [cv("", "e"), cv("m", "i"), coda("t", "o")],

  user: [cv("y", "u"), longV("u"), cv("z", "a"), coda("en_r", "a")],
  data: [cv("d", "e"), cv("", "i"), cv("t", "a")],
  file: [cv("f", "a"), cv("", "i"), coda("l", "u")],
  path: [cv("p", "a"), coda("th", "u")],
  name: [cv("n", "e"), cv("", "i"), coda("m", "u")],
  text: [cv("t", "e"), coda("k", "u"), coda("s", "u"), coda("t", "o")],
  line: [cv("l", "a"), cv("", "i"), nasal()],
  word: [cv("w", "a"), longV("a"), coda("d", "o")],
  token: [cv("t", "o"), longV("o"), cv("k", "u"), nasal()],
  tokens: [cv("t", "o"), longV("o"), cv("k", "u"), nasal(), coda("z", "u")],
  frame: [coda("f", "u"), cv("en_r", "e"), cv("", "i"), coda("m", "u")],
  frames: [coda("f", "u"), cv("en_r", "e"), cv("", "i"), coda("m", "u"), coda("z", "u")],
  phase: [cv("f", "e"), cv("", "i"), coda("z", "u")],
  voice: [cv("v", "o"), cv("", "i"), coda("s", "u")],
  audio: [cv("", "o"), longV("o"), cv("d", "i"), cv("", "o")],
  sound: [cv("s", "a"), cv("", "u"), nasal(), coda("d", "o")],
  sample: [cv("s", "a"), nasal(), coda("p", "u"), coda("l", "u")],
  samples: [cv("s", "a"), nasal(), coda("p", "u"), coda("l", "u"), coda("z", "u")],
  rate: [cv("en_r", "e"), cv("", "i"), coda("t", "o")],
  tempo: [cv("t", "e"), nasal(), cv("p", "o")],
  fast: [cv("f", "a"), coda("s", "u"), coda("t", "o")],
  ultra: [cv("", "u"), coda("l", "u"), coda("t", "o"), cv("en_r", "a")],
  speech: [coda("s", "u"), cv("p", "i"), longV("i"), coda("ch", "i")],
  ratio: [cv("en_r", "e"), cv("", "i"), cv("sh", "o")],
  score: [coda("s", "u"), cv("k", "o"), cv("", "a")],
  high: [cv("h", "a"), cv("", "i")],
  low: [cv("l", "o"), cv("", "u")],
  mid: [cv("m", "i"), coda("d", "o")],
  max: [cv("m", "a"), coda("k", "u"), coda("s", "u")],
  min: [cv("m", "i"), nasal()],
  mean: [cv("m", "i"), longV("i"), nasal()],
  peak: [cv("p", "i"), longV("i"), coda("k", "u")],
  gain: [cv("g", "e"), cv("", "i"), nasal()],
  pitch: [cv("p", "i"), gem("i"), coda("ch", "i")],
  formant: [cv("f", "o"), longV("o"), cv("m", "a"), nasal(), coda("t", "o")],
  vowel: [cv("v", "a"), cv("", "u"), cv("", "e"), coda("l", "u")],
  cons: [cv("k", "o"), nasal(), coda("s", "u")],
  mora: [cv("m", "o"), cv("r", "a")],
  kana: [cv("k", "a"), cv("n", "a")],
  pole: [cv("p", "o"), cv("", "u"), coda("l", "u")],
  zero: [cv("z", "e"), cv("en_r", "o")],
  decoder: [cv("d", "i"), cv("k", "o"), longV("o"), cv("d", "a"), longV("a")],
  engine: [cv("", "e"), nasal(), cv("j", "i"), nasal()],
  bridge: [coda("b", "u"), cv("en_r", "i"), gem("i"), coda("j", "i")],
  live: [cv("l", "a"), cv("", "i"), coda("v", "u")],
  status: [coda("s", "u"), cv("t", "e"), cv("", "i"), cv("t", "a"), coda("s", "u")],
  state: [coda("s", "u"), cv("t", "e"), cv("", "i"), coda("t", "o")],
  cache: [cv("ky", "a"), gem("a"), coda("sh", "u")],
  buffer: [cv("b", "a"), gem("a"), cv("f", "a"), longV("a")],
  buf: [cv("b", "a"), coda("f", "u")],
  array: [cv("", "a"), cv("en_r", "e"), cv("", "i")],
  vec: [cv("v", "e"), coda("k", "u")],
  float: [coda("f", "u"), cv("l", "o"), cv("", "u"), coda("t", "o")],
  int: [cv("", "i"), nasal(), coda("t", "o")],
  uint: [cv("y", "u"), longV("u"), cv("", "i"), nasal(), coda("t", "o")],
  bit: [cv("b", "i"), coda("t", "o")],
  bits: [cv("b", "i"), coda("ts", "u")],
  byte: [cv("b", "a"), cv("", "i"), coda("t", "o")],
  bytes: [cv("b", "a"), cv("", "i"), coda("ts", "u")],
  str: [coda("s", "u"), coda("t", "o"), cv("en_r", "i"), nasal(), coda("g", "u")],
  string: [coda("s", "u"), coda("t", "o"), cv("en_r", "i"), nasal(), coda("g", "u")],
  num: [cv("n", "a"), coda("m", "u")],
  number: [cv("n", "a"), coda("m", "u"), cv("b", "a"), longV("a")],
  bool: [cv("b", "u"), longV("u"), coda("l", "u")],
  key: [cv("k", "i"), longV("i")],
  val: [cv("v", "a"), coda("l", "u")],
  value: [cv("v", "a"), cv("ry", "u"), longV("u")],
  idx: [cv("", "i"), nasal(), cv("d", "e"), coda("k", "u"), coda("s", "u")],
  index: [cv("", "i"), nasal(), cv("d", "e"), coda("k", "u"), coda("s", "u")],
  opt: [cv("", "o"), coda("p", "u"), coda("t", "o")],
  opts: [cv("", "o"), coda("p", "u"), coda("ts", "u")],
  cfg: [cv("k", "o"), nasal(), cv("f", "i"), coda("g", "u")],
  config: [cv("k", "o"), nasal(), cv("f", "i"), coda("g", "u")],
  err: [cv("", "e"), cv("en_r", "a"), longV("a")],
  error: [cv("", "e"), cv("en_r", "a"), longV("a")],
  msg: [cv("m", "e"), cv("s", "e"), longV("e"), coda("j", "i")],
  res: [cv("en_r", "e"), coda("s", "u")],
  req: [cv("en_r", "e"), coda("k", "u")],
  ctx: [cv("k", "o"), nasal(), cv("t", "e"), coda("k", "u"), coda("s", "u"), coda("t", "o")],
  fn: [cv("f", "a"), nasal(), coda("k", "u")],
  func: [cv("f", "a"), nasal(), coda("k", "u")],
  function: [cv("f", "a"), nasal(), coda("k", "u"), cv("sh", "o"), nasal()],
  client: [coda("k", "u"), cv("l", "a"), cv("", "i"), cv("", "a"), nasal(), coda("t", "o")],
  server: [cv("s", "a"), longV("a"), cv("v", "a"), longV("a")],
  model: [cv("m", "o"), cv("d", "e"), coda("l", "u")],
  query: [coda("k", "u"), cv("w", "e"), cv("en_r", "i")],
  result: [cv("en_r", "i"), cv("z", "a"), coda("l", "u"), coda("t", "o")],
  true: [coda("t", "o"), cv("en_r", "u"), longV("u")],
  false: [cv("f", "o"), coda("l", "u"), coda("s", "u")],
  null: [cv("n", "a"), coda("l", "u")],
  none: [cv("n", "a"), nasal()],
  void: [cv("v", "o"), cv("", "i"), coda("d", "o")],
  pass: [cv("p", "a"), coda("s", "u")],
  fail: [cv("f", "e"), cv("", "i"), coda("l", "u")],
  to: [cv("t", "u"), longV("u")],
  from: [coda("f", "u"), cv("en_r", "o"), coda("m", "u")],
  via: [cv("v", "i"), cv("", "a")],
  with: [cv("w", "i"), coda("dh", "u")],
  by: [cv("b", "a"), cv("", "i")],
  of: [cv("", "o"), coda("v", "u")],
  in: [cv("", "i"), nasal()],
  on: [cv("", "o"), nasal()],
  at: [cv("", "a"), coda("t", "o")],
  for: [cv("f", "o"), longV("o")],
  and: [cv("", "a"), nasal(), coda("d", "o")],
  or: [cv("", "o"), cv("", "a")],
  not: [cv("n", "o"), coda("t", "o")],
  is: [cv("", "i"), coda("z", "u")],
  has: [cv("h", "a"), coda("z", "u")],
});

const DIGIT_WORDS = Object.freeze({
  "0": [cv("z", "e"), cv("en_r", "o")],
  "1": [cv("w", "a"), nasal()],
  "2": [cv("t", "u"), longV("u")],
  "3": [coda("th", "u"), cv("en_r", "i"), longV("i")],
  "4": [cv("f", "o"), longV("o")],
  "5": [cv("f", "a"), cv("", "i"), coda("v", "u")],
  "6": [cv("sh", "i"), coda("k", "u"), coda("s", "u")],
  "7": [cv("s", "e"), cv("v", "u"), nasal()],
  "8": [cv("", "e"), cv("", "i"), coda("t", "o")],
  "9": [cv("n", "a"), cv("", "i"), nasal()],
  "10": [cv("t", "e"), nasal()],
  "11": [cv("", "i"), cv("l", "e"), cv("v", "u"), nasal()],
  "12": [coda("t", "o"), cv("w", "e"), coda("l", "u"), coda("v", "u")],
  "16": [cv("sh", "i"), coda("k", "u"), coda("s", "u"), cv("t", "i"), longV("i"), nasal()],
  "22": [coda("t", "o"), cv("w", "e"), nasal(), cv("t", "i"), cv("t", "u"), longV("u")],
  "24": [coda("t", "o"), cv("w", "e"), nasal(), cv("t", "i"), cv("f", "o"), longV("o")],
  "32": [cv("th", "a"), longV("a"), cv("t", "i"), cv("t", "u"), longV("u")],
  "44": [cv("f", "o"), longV("o"), cv("t", "i"), cv("f", "o"), longV("o")],
  "48": [cv("f", "o"), longV("o"), cv("t", "i"), cv("", "e"), cv("", "i"), coda("t", "o")],
  "64": [cv("sh", "i"), coda("k", "u"), coda("s", "u"), cv("t", "i"), cv("f", "o"), longV("o")],
  "128": [cv("w", "a"), nasal(), coda("t", "o"), cv("w", "e"), nasal(), cv("t", "i"), cv("", "e"), cv("", "i"), coda("t", "o")],
  "256": [cv("t", "u"), longV("u"), cv("f", "i"), coda("f", "u"), cv("t", "i"), cv("sh", "i"), coda("k", "u"), coda("s", "u")],
  "512": [cv("f", "a"), cv("", "i"), coda("v", "u"), coda("t", "o"), cv("w", "e"), coda("l", "u"), coda("v", "u")],
});

function cloneSeq(seq) {
  return seq.map((x) => ({ ...x }));
}

function digitsToMorae(numStr) {
  if (DIGIT_WORDS[numStr]) return cloneSeq(DIGIT_WORDS[numStr]);
  const out = [];
  for (const ch of numStr) {
    const d = DIGIT_WORDS[ch];
    if (d) out.push(...cloneSeq(d));
  }
  return out;
}

/**
 * General rule-based English G2P fallback for arbitrary unseen English words in function names.
 */
export function englishWordRuleG2P(rawWord) {
  const w = rawWord.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return [];
  if (w.length === 1) return spellLetters(w);

  const hasMagicE =
    w.length >= 4 &&
    w.endsWith("e") &&
    !"aeiouy".includes(w[w.length - 2]) &&
    "aeiou".includes(w[w.length - 3]) &&
    !w.endsWith("le");

  const limit = hasMagicE ? w.length - 1 : w.length;
  const out = [];
  let i = 0;

  const mapConsonant = (iPos) => {
    const two = w.slice(iPos, Math.min(limit, iPos + 2));
    if (two === "sh") return ["sh", 2];
    if (two === "ch") return ["ch", 2];
    if (two === "th") return ["th", 2];
    if (two === "ph") return ["f", 2];
    if (two === "wh") return ["w", 2];
    if (two === "ck") return ["k", 2];
    if (two === "ng") return ["N", 2];
    if (two === "qu") return ["kw", 2];
    const ch = w[iPos];
    if (ch === "c") {
      const nx = w[iPos + 1] || "";
      return ["eiy".includes(nx) ? "s" : "k", 1];
    }
    if (ch === "g") {
      const nx = w[iPos + 1] || "";
      return ["ei".includes(nx) ? "j" : "g", 1];
    }
    if (ch === "r") return ["en_r", 1];
    if (ch === "l") return ["l", 1];
    if (ch === "v") return ["v", 1];
    if (ch === "x") return ["ks", 1];
    if (ch === "q") return ["k", 1];
    return [ch, 1];
  };

  const mapVowelAt = (iPos) => {
    const rest = w.slice(iPos, limit);
    if (rest.startsWith("tion")) return { seq: [cv("sh", "o"), nasal()], len: 4, hasOnset: true };
    if (rest.startsWith("sion")) return { seq: [cv("j", "o"), nasal()], len: 4, hasOnset: true };
    if (rest.startsWith("igh")) return { v: ["a", "i"], len: 3 };
    if (rest.startsWith("ee") || rest.startsWith("ea")) return { v: ["i", "ー"], len: 2 };
    if (rest.startsWith("oo")) return { v: ["u", "ー"], len: 2 };
    if (rest.startsWith("ou") || rest.startsWith("ow")) return { v: ["a", "u"], len: 2 };
    if (rest.startsWith("ai") || rest.startsWith("ay") || rest.startsWith("ei")) return { v: ["e", "i"], len: 2 };
    if (rest.startsWith("oi") || rest.startsWith("oy")) return { v: ["o", "i"], len: 2 };
    if (rest.startsWith("au") || rest.startsWith("aw")) return { v: ["o", "ー"], len: 2 };
    if (rest.startsWith("ar")) return { v: ["a", "ー"], len: 2 };
    if (rest.startsWith("or")) return { v: ["o", "ー"], len: 2 };
    if (rest.startsWith("er") || rest.startsWith("ir") || rest.startsWith("ur")) return { v: ["a", "ー"], len: 2 };

    const ch = w[iPos];
    const isMagicVowel = hasMagicE && iPos === w.length - 3;
    if (isMagicVowel) {
      if (ch === "a") return { v: ["e", "i"], len: 1 };
      if (ch === "i" || ch === "y") return { v: ["a", "i"], len: 1 };
      if (ch === "o") return { v: ["o", "u"], len: 1 };
      if (ch === "u") return { v: ["y_u", "ー"], len: 1 };
      if (ch === "e") return { v: ["i", "ー"], len: 1 };
    }
    if (ch === "a") return { v: ["a"], len: 1 };
    if (ch === "e") return { v: ["e"], len: 1 };
    if (ch === "i" || ch === "y") return { v: ["i"], len: 1 };
    if (ch === "o") return { v: ["o"], len: 1 };
    return { v: ["a"], len: 1 };
  };

  let pendingOnset = "";
  while (i < limit) {
    if (w.slice(i, limit).startsWith("tion") || w.slice(i, limit).startsWith("sion")) {
      if (pendingOnset) {
        out.push(coda(pendingOnset, "u"));
        pendingOnset = "";
      }
      const vm = mapVowelAt(i);
      out.push(...vm.seq);
      i += vm.len;
      continue;
    }

    const ch = w[i];
    const isVowel = "aeiou".includes(ch) || (ch === "y" && i > 0);
    if (isVowel) {
      const vm = mapVowelAt(i);
      const v0 = vm.v[0] === "y_u" ? "u" : vm.v[0];
      const cUse = vm.v[0] === "y_u" && !pendingOnset ? "y" : pendingOnset;
      out.push(cv(cUse, v0));
      pendingOnset = "";
      if (vm.v.length > 1) {
        if (vm.v[1] === "ー") out.push(longV(v0));
        else out.push(cv("", vm.v[1]));
      }
      i += vm.len;
    } else {
      if (i + 1 < limit && w[i + 1] === ch && !"aeious".includes(ch)) {
        i++;
        continue;
      }
      const [cSym, step] = mapConsonant(i);
      i += step;
      if (cSym === "N") {
        if (pendingOnset) {
          out.push(coda(pendingOnset, "u"));
          pendingOnset = "";
        }
        out.push(nasal());
        continue;
      }
      if (cSym === "kw") {
        if (pendingOnset) out.push(coda(pendingOnset, "u"));
        out.push(coda("k", "u"));
        pendingOnset = "w";
        continue;
      }
      if (cSym === "ks") {
        if (pendingOnset) out.push(coda(pendingOnset, "u"));
        out.push(coda("k", "u"));
        pendingOnset = "s";
        continue;
      }
      if (pendingOnset) {
        if (pendingOnset === "m" || pendingOnset === "n") {
          out.push(nasal());
        } else {
          out.push(coda(pendingOnset, "u"));
        }
      }
      pendingOnset = cSym;
    }
  }

  if (w.endsWith("le") && w.length >= 3 && !"aeiou".includes(w[w.length - 3])) {
    if (pendingOnset && pendingOnset !== "l") out.push(coda(pendingOnset, "u"));
    out.push(coda("l", "u"));
  } else if (pendingOnset) {
    if (pendingOnset === "n") out.push(nasal());
    else out.push(coda(pendingOnset, pendingOnset === "t" || pendingOnset === "d" ? "o" : "u"));
  }

  return out;
}

/**
 * Converts a single code identifier or English phrase (`encodeWav16Bit`, `get_user_id`)
 * into articulatory morae, tagging each sub-token with `inLexicalWord: true` and `isWordStart`!
 */
export function englishCodeToPhoneticMorae(ident, markLexical = true) {
  const tokens = splitCodeIdentifier(ident);
  const morae = [];
  for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
    const tok = tokens[tIdx];
    const lower = tok.toLowerCase();
    let subSeq = [];

    if (/^\d+$/.test(tok)) {
      subSeq = digitsToMorae(tok);
    } else if (CODE_WORD_LEXICON[lower]) {
      subSeq = cloneSeq(CODE_WORD_LEXICON[lower]);
    } else if (SPELL_OUT_ACRONYMS.has(lower) || (tok.length >= 1 && tok.length <= 5 && /^[A-Z]+$/.test(tok))) {
      subSeq = spellLetters(lower);
    } else if (lower.length > 3 && lower.endsWith("s") && CODE_WORD_LEXICON[lower.slice(0, -1)]) {
      subSeq = cloneSeq(CODE_WORD_LEXICON[lower.slice(0, -1)]);
      const lastC = subSeq[subSeq.length - 1]?.c || "";
      const pluralC = ["p", "t", "k", "f", "th"].includes(lastC) ? "s" : "z";
      subSeq.push(coda(pluralC, "u"));
    } else {
      subSeq = englishWordRuleG2P(lower);
    }

    for (let k = 0; k < subSeq.length; k++) {
      morae.push({
        ...subSeq[k],
        inLexicalWord: markLexical,
        isWordStart: markLexical && k === 0,
        isWordEnd: markLexical && k === subSeq.length - 1,
        sourceIdent: tok,
      });
    }
  }
  return morae;
}


const KUDA_MORA_KATA = Object.freeze({
  "a":"ア","i":"イ","u":"ウ","e":"エ","o":"オ",
  "ka":"カ","ki":"キ","ku":"ク","ke":"ケ","ko":"コ",
  "kya":"キャ","kyu":"キュ","kyo":"キョ",
  "ga":"ガ","gi":"ギ","gu":"グ","ge":"ゲ","go":"ゴ",
  "gya":"ギャ","gyu":"ギュ","gyo":"ギョ",
  "sa":"サ","si":"スィ","su":"ス","se":"セ","so":"ソ",
  "sha":"シャ","shi":"シ","shu":"シュ","she":"シェ","sho":"ショ",
  "za":"ザ","zi":"ズィ","zu":"ズ","ze":"ゼ","zo":"ゾ",
  "ja":"ジャ","ji":"ジ","ju":"ジュ","je":"ジェ","jo":"ジョ",
  "ta":"タ","ti":"ティ","tu":"トゥ","te":"テ","to":"ト",
  "tsa":"ツァ","tsi":"ツィ","tsu":"ツ","tse":"ツェ","tso":"ツォ",
  "cha":"チャ","chi":"チ","chu":"チュ","che":"チェ","cho":"チョ",
  "da":"ダ","di":"ディ","du":"ドゥ","de":"デ","do":"ド",
  "na":"ナ","ni":"ニ","nu":"ヌ","ne":"ネ","no":"ノ",
  "nya":"ニャ","nyu":"ニュ","nyo":"ニョ",
  "ha":"ハ","hi":"ヒ","hu":"フ","he":"ヘ","ho":"ホ",
  "hya":"ヒャ","hyu":"ヒュ","hyo":"ヒョ",
  "fa":"ファ","fi":"フィ","fu":"フ","fe":"フェ","fo":"フォ",
  "ba":"バ","bi":"ビ","bu":"ブ","be":"ベ","bo":"ボ",
  "bya":"ビャ","byu":"ビュ","byo":"ビョ",
  "va":"ヴァ","vi":"ヴィ","vu":"ヴ","ve":"ヴェ","vo":"ヴォ",
  "vya":"ヴャ","vyu":"ヴュ","vyo":"ヴョ",
  "pa":"パ","pi":"ピ","pu":"プ","pe":"ペ","po":"ポ",
  "pya":"ピャ","pyu":"ピュ","pyo":"ピョ",
  "ma":"マ","mi":"ミ","mu":"ム","me":"メ","mo":"モ",
  "mya":"ミャ","myu":"ミュ","myo":"ミョ",
  "ya":"ヤ","yu":"ユ","yo":"ヨ",
  "ra":"ラ","ri":"リ","ru":"ル","re":"レ","ro":"ロ",
  "rya":"リャ","ryu":"リュ","ryo":"リョ",
  "wa":"ワ","wi":"ウィ","we":"ウェ","wo":"ウォ",
});

const KUDA_TOKEN_LOANWORDS = Object.freeze({
  c: "シー",
  r: "アール",
  pc: "ピーシー",
  asr: "エーエスアール",
  tts: "ティーティーエス",
  mac: "マック",
  get: "ゲット",
  set: "セット",
  put: "プット",
  fetch: "フェッチ",
  encode: "エンコード",
  check: "チェック",
  user: "ユーザー",
  data: "データ",
  bit: "ビット",
  "6": "シックス",
  "16": "シックスティーン",
});

function engMoraToKata(m) {
  if (m.kind === "N") return "ン";
  if (m.kind === "Q") return "ッ";
  if (m.kind === "LONG") return "ー";
  let c = m.c || "";
  const v = m.v || "u";
  if (c === "en_r" || c === "l") c = "r";
  if (c === "th") c = (v === "i") ? "sh" : "s";
  if (c === "dh") c = (v === "i") ? "j" : "z";
  if (c === "v") c = "b";
  const key = c + v;
  return KUDA_MORA_KATA[key] || KUDA_MORA_KATA[v] || "ウ";
}

function renderCodeTokenForKuda(tok) {
  const low = String(tok || "").toLowerCase();
  if (KUDA_TOKEN_LOANWORDS[low]) return KUDA_TOKEN_LOANWORDS[low];
  if (/^[A-Z]{2,6}$/.test(tok) && !CODE_WORD_LEXICON[low]) {
    let acc = "";
    for (const ch of low) {
      if (KUDA_TOKEN_LOANWORDS[ch]) acc += KUDA_TOKEN_LOANWORDS[ch];
      else acc += englishCodeToPhoneticMorae(ch, true).map(engMoraToKata).join("");
    }
    return acc;
  }
  return englishCodeToPhoneticMorae(tok, true).map(engMoraToKata).join("");
}

/**
 * Converts raw Japanese + English function-name text into Kuda-ready lexical-marked Katakana/Hiragana
 * preserving `⟪...⟫` (`\u27EA...\u27EB`) and `/` minor accentual-phrase boundaries.
 */
export function compileTextForKuda(rawText, opts = {}) {
  const enableLex = opts.lexicalMarkers !== false;
  const ann = annotateLexicalWords(rawText, { lexicalMarkers: enableLex });
  let out = "";
  let i = 0;
  let afterGlue = false;
  while (i < ann.length) {
    const ch = ann[i];
    if (isLexOpenChar(ch)) {
      const closeIdx = ann.indexOf(LEX_CLOSE, i + 1);
      if (closeIdx > i) {
        const inner = ann.slice(i + 1, closeIdx);
        if (afterGlue && out.length > 0 && !/[、。！？!?/\s]$/.test(out)) {
          out += "/";
        }
        afterGlue = false;
        if (/[A-Za-z]/.test(inner)) {
          const toks = splitCodeIdentifier(inner);
          const renderedToks = toks.map(renderCodeTokenForKuda);
          const isFuncIdent = inner.includes("_") || /[a-z][A-Z0-9]/.test(inner);
          const preBrk = (isFuncIdent && out.length > 0 && !/[、。！？!?]$/.test(out)) ? "、" : "";
          const postBrk = isFuncIdent ? "、" : "";
          out += preBrk + LEX_OPEN + renderedToks.join("/") + LEX_CLOSE + postBrk;
        } else {
          out += LEX_OPEN + inner + LEX_CLOSE;
        }
        i = closeIdx + 1;
        continue;
      }
    }
    if ("、，,。．.！？!?… ".includes(ch)) {
      afterGlue = false;
      out += ch;
      i++;
      continue;
    }
    if (/[A-Za-z0-9_]/.test(ch) && !enableLex) {
      let j = i + 1;
      while (j < ann.length && /[A-Za-z0-9_]/.test(ann[j])) j++;
      const ident = ann.slice(i, j);
      if (/[A-Za-z]/.test(ident)) {
        out += splitCodeIdentifier(ident).map(renderCodeTokenForKuda).join("");
      } else {
        out += japaneseSmallIntToKana(Number(ident) || 0);
      }
      i = j;
      continue;
    }
    afterGlue = true;
    out += ch;
    i++;
  }
  return { annotatedText: ann, kudaText: out };
}
