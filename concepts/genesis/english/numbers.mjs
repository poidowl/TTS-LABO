// Preserve one display token and one user focus index per written quantity.
// The returned English words still have individual syllable boundaries.
// Share time recognition with transcript normalization. A bare hour needs
// an AM/PM marker. A period after "pm" is sentence punctuation.
export const quantityPattern = /\d{1,2}:\d{2}(?![\d:])(?:[ \t]*[ap](?:\.m\b\.?|m\b))?|(?<![\w$.:,-])\d{1,2}[ \t]*[ap](?:\.m\b\.?|m\b)|(?:(?<!\w)-)?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:%|(?:st|nd|rd|th)\b)?/gi;

const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const scales = ["", "thousand", "million", "billion"];
const ordinal = { one:"first", two:"second", three:"third", five:"fifth", eight:"eighth",
  nine:"ninth", twelve:"twelfth" };
const digits = s => [...s].map(d=>small[d]);

function cardinal(n) {
  if (n < 20) return [small[n]];
  if (n < 100) return [tens[Math.floor(n / 10)], ...(n % 10 ? [small[n % 10]] : [])];
  const scale = n < 1000 ? 0 : Math.floor(Math.log10(n) / 3);
  const divisor = scale ? 1000 ** scale : 100;
  return [...cardinal(Math.floor(n / divisor)), scales[scale] || "hundred",
    ...(n % divisor ? cardinal(n % divisor) : [])];
}

function clock(token) {
  const match = /^(\d{1,2})(?::(\d{2}))?(?:[ \t]*([ap])\.?m\.?)?$/i.exec(token);
  if (!match || !match[2] && !match[3]) throw Error("Invalid English time " + token);
  const [,h,m="00",marker] = match;
  const hour=Number(h), minute=Number(m);
  if (hour>23 || minute>59 || marker && (hour<1 || hour>12))
    throw Error("Invalid English time " + token);
  const words = cardinal(hour);
  if (minute) {
    if (minute < 10) words.push("oh");
    words.push(...cardinal(minute));
  } else if (!marker) {
    if (!hour) return ["midnight"];
    words.push(hour>12 ? "hundred" : "o'clock");
  }
  if (marker) words.push(marker.toLowerCase()==="a" ? "a.m." : "p.m.");
  return words;
}

function dollars(whole, fraction) {
  if (whole.length>12 || fraction?.length>2)
    throw Error("Expected dollars and at most two decimal places");
  const n=Number(whole), cents=Number((fraction ?? "").padEnd(2,"0"));
  const words = n || !cents ? [...cardinal(n), n===1 ? "dollar" : "dollars"] : [];
  if (cents) {
    if (words.length) words.push("and");
    words.push(...cardinal(cents), cents===1 ? "cent" : "cents");
  }
  return words;
}

function order(whole, suffix) {
  if (whole.length>12) throw Error("Ordinal exceeds billions");
  const ending = /1\d$/.test(whole) ? "th" : ({1:"st",2:"nd",3:"rd"})[whole.at(-1)] ?? "th";
  if (suffix!==ending) throw Error("Invalid ordinal " + whole + suffix);
  const words = cardinal(Number(whole)), last = words.pop();
  words.push(ordinal[last] ?? last.replace(/y$/,"ie")+"th");
  return words;
}

export function numberWords(token) {
  if (token.includes(":") || /[ap]\.?m\.?$/i.test(token)) return clock(token);
  const sign = token.startsWith("-") ? ["minus"] : [];
  const [whole, fraction] = token.replace(/[^0-9.]/g,"").split(".");
  const suffix = /(st|nd|rd|th)$/i.exec(token);
  if (suffix) {
    if (fraction) throw Error("Expected a whole ordinal");
    return [...sign,...order(whole, suffix[0].toLowerCase())];
  }
  if (token.includes("$")) return [...sign,...dollars(whole, fraction)];
  const words = /^0\d/.test(whole) || whole.length>12 ? digits(whole) : cardinal(Number(whole));
  if (fraction) words.push("point", ...digits(fraction));
  if (token.endsWith("%")) words.push("percent");
  return [...sign,...words];
}
