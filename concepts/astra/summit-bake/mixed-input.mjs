const LETTER = [
  "エー", "ビー", "シー", "ディー", "イー", "エフ", "ジー", "エイチ", "アイ",
  "ジェー", "ケー", "エル", "エム", "エヌ", "オー", "ピー", "キュー", "アール",
  "エス", "ティー", "ユー", "ブイ", "ダブリュー", "エックス", "ワイ", "ゼット",
];
const DIGIT = ["ゼロ","いち","に","さん","よん","ご","ろく","なな","はち","きゅう"];
const WORD = {
  pr:"ピーアール", cli:"シーエルアイ", bake:"ベイク", summit:"サミット",
  github:"ギットハブ", chrome:"クローム", solo:"ソロ", tts:"ティーティーエス", wav:"ウエーブ", wasm:"ワズム",
  js:"ジェーエス", html:"エイチティーエムエル", api:"エーピーアイ", openai:"オープンエーアイ",
};
const UNIT = {
  hz:"ヘルツ", khz:"キロヘルツ", mhz:"メガヘルツ", ghz:"ギガヘルツ",
  kb:"キロバイト", mb:"メガバイト", gb:"ギガバイト", tb:"テラバイト",
  db:"デシベル", ms:"ミリびょう", "%":"パーセント",
};
function digitReading(s) { return [...s].map(x => DIGIT[Number(x)]).join(""); }

function groupReading(s) {
  const [th, hu, te, on] = s.padStart(4, "0").split("").map(Number);
  return (th ? ({1:"せん",3:"さんぜん",8:"はっせん"}[th] ?? DIGIT[th] + "せん") : "") +
    (hu ? ({1:"ひゃく",3:"さんびゃく",6:"ろっぴゃく",8:"はっぴゃく"}[hu] ?? DIGIT[hu] + "ひゃく") : "") +
    (te ? (te === 1 ? "" : DIGIT[te]) + "じゅう" : "") + (on ? DIGIT[on] : "");
}

function numberReading(raw) {
  const [whole, fraction] = raw.replace(/,/g, "").split(".");
  let reading = "";
  if (whole === "0" || whole.startsWith("0") || whole.length > 12) {
    reading = digitReading(whole);
  } else {
    const units = ["","まん","おく"];
    for (let end = whole.length, j = 0; end > 0; end -= 4, j++) {
      const group = groupReading(whole.slice(Math.max(0,end-4),end));
      if (group) reading = group + units[j] + reading;
    }
  }
  return reading + (fraction === undefined ? "" : "てん" + digitReading(fraction));
}

export function preparePaste(value) {
  return String(value)
    .replace(/[\uFF01-\uFF5E]/gu, c => "！？".includes(c) ? c : String.fromCharCode(c.charCodeAt(0)-0xFEE0))
    .replace(/\[([^\]\r\n]+)\]\(\s*https?:\/\/[^)\r\n]+\)/giu, "$1")
    .replace(/\(\s*https?:\/\/[^)\r\n]+\)/giu, "")
    .replace(/https?:\/\/[\x21-\x7E]+/giu, "")
    .replace(/[ \t]*[#＃][ \t]*(?=\d)/gu, "")
    .replace(/[\u0060*]/gu, "")
    .replace(/[「」『』【】“”‘”"]/gu, "")
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "")
    .replace(/(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:[ \t]*(kHz|MHz|GHz|Hz|KB|MB|GB|TB|dB|ms|%)(?![A-Za-z]))?/gi,
      (_, n, fraction, unit) => numberReading(n + (fraction ?? "")) + (unit ? UNIT[unit.toLowerCase()] : ""))
    .replace(/\.koe\b/gi, "こえ")
    .replace(/[A-Za-z]+/g, s => Object.hasOwn(WORD,s.toLowerCase())
      ? WORD[s.toLowerCase()] : [...s.toUpperCase()].map(x => LETTER[x.charCodeAt(0)-65]).join(""));
}
