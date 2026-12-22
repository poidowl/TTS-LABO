/**
 * neon/dm01/demon_dm02_resolver.mjs — Ultra-Thin Zero-EQ Japanese -> DM02 Resolver (M3)
 * Pure symbolic phonology + causal multi-AP Tokyo prosody. Zero weights/audio/deps.
 */
import { DM02_SR, DM02_HOP, buildDm02FromGestures, decodeDm02 } from "./dm02_body_codec.mjs";

const KANA_MAP = Object.freeze({
  あ:["a"],い:["i"],う:["u"],え:["e"],お:["o"],か:["k","a"],き:["k","i"],く:["k","u"],け:["k","e"],こ:["k","o"],
  さ:["s","a"],し:["sh","i"],す:["s","u"],せ:["s","e"],そ:["s","o"],た:["t","a"],ち:["ch","i"],つ:["ts","u"],て:["t","e"],と:["t","o"],
  な:["n","a"],に:["n","i"],ぬ:["n","u"],ね:["n","e"],の:["n","o"],は:["h","a"],ひ:["h","i"],ふ:["h","u"],へ:["h","e"],ほ:["h","o"],
  ま:["m","a"],み:["m","i"],む:["m","u"],め:["m","e"],も:["m","o"],や:["y","a"],ゆ:["y","u"],よ:["y","o"],
  ら:["r","a"],り:["r","i"],る:["r","u"],れ:["r","e"],ろ:["r","o"],わ:["w","a"],を:["o"],ん:["N"],
  が:["g","a"],ぎ:["g","i"],ぐ:["g","u"],げ:["g","e"],ご:["g","o"],ざ:["z","a"],じ:["j","i"],ず:["z","u"],ぜ:["z","e"],ぞ:["z","o"],
  だ:["d","a"],ぢ:["j","i"],づ:["z","u"],で:["d","e"],ど:["d","o"],ば:["b","a"],び:["b","i"],ぶ:["b","u"],べ:["b","e"],ぼ:["b","o"],
  ぱ:["p","a"],ぴ:["p","i"],ぷ:["p","u"],ぺ:["p","e"],ぽ:["p","o"],
  きゃ:["k","y","a"],きゅ:["k","y","u"],きょ:["k","y","o"],しゃ:["sh","a"],しゅ:["sh","u"],しょ:["sh","o"],
  ちゃ:["ch","a"],ちゅ:["ch","u"],ちょ:["ch","o"],にゃ:["n","y","a"],にゅ:["n","y","u"],にょ:["n","y","o"],
  ひゃ:["h","y","a"],ひゅ:["h","y","u"],ひょ:["h","y","o"],みゃ:["m","y","a"],みゅ:["m","y","u"],みょ:["m","y","o"],
  りゃ:["r","y","a"],りゅ:["r","y","u"],りょ:["r","y","o"],ぎゃ:["g","y","a"],ぎゅ:["g","y","u"],ぎょ:["g","y","o"],
  じゃ:["j","a"],じゅ:["j","u"],じょ:["j","o"],びゃ:["b","y","a"],びゅ:["b","y","u"],びょ:["b","y","o"],
  ぴゃ:["p","y","a"],ぴゅ:["p","y","u"],ぴょ:["p","y","o"],
  ふぁ:["f","a"],ふぃ:["f","i"],ふぇ:["f","e"],ふぉ:["f","o"],てぃ:["t","i"],でぃ:["d","i"],とぅ:["t","u"],どぅ:["d","u"],
  しぇ:["sh","e"],じぇ:["j","e"],ちぇ:["ch","e"],つぁ:["ts","a"],つぃ:["ts","i"],つぇ:["ts","e"],つぉ:["ts","o"],
  ゔぁ:["v","a"],ゔぃ:["v","i"],ゔ:["v","u"],ゔぇ:["v","e"],ゔぉ:["v","o"],うぃ:["w","i"],うぇ:["w","e"],うぉ:["w","o"],
});

const KANJI_RULES = (
  "溶鉄:ようてつ|今日:きょう|明日:あした|昨日:きのう|一緒:いっしょ|天気:てんき|元気:げんき|綺麗:きれい|" +
  "静か:しずか|温か:あたたか|暖か:あたたか|夜空:よぞら|夕方:ゆうがた|湖:みずうみ|木の葉:きのは|" +
  "分身局:ぶんしんきょく|寿司:すし|刺身:さしみ|餡パン:あんぱん|蜜柑:みかん|本当:ほんとう|" +
  "時間:じかん|言葉:ことば|音楽:おんがく|世界:せかい|先生:せんせい|学校:がっこう|電車:でんしゃ|" +
  "電話:でんわ|部屋:へや|散歩:さんぽ|お茶:おちゃ|空:そら|海:うみ|山:やま|川:かわ|雨:あめ|雪:ゆき|" +
  "花:はな|星:ほし|月:つき|風:かぜ|水:みず|木:き|葉:は|目:め|耳:みみ|口:くち|手:て|足:あし|" +
  "声:こえ|音:おと|心:こころ|人:ひと|子:こ|私:わたし|僕:ぼく|君:きみ|皆:みんな|今:いま|朝:あさ|" +
  "昼:ひる|夜:よる|春:はる|夏:なつ|秋:あき|冬:ふゆ|本:ほん|歌:うた|話:はなし|喋:しゃべ|遊:あそ|" +
  "眠:ねむ|読:よ|食べ:たべ|食:た|飲み:のみ|飲:の|見:み|聞:き|行:い|来:く|帰:かえ|言:い|思:おも|" +
  "知:し|出:で|入:はい|待:ま|持:も|買:か|書:か|作:つく|走:はし|歩:ある|笑:わら|光:ひか|降:ふ|" +
  "吹:ふ|揺:ゆ|晴:は|良:い|好:す|大:おお|小:ちい|新:あたら|高:たか|長:なが|早:はや|速:はや|" +
  "多:おお|少:すく|白:しろ|黒:くろ|赤:あか|青:あお|楽:たの|嬉:うれ|優:やさ|可愛:かわい|日:ひ"
).split("|").map((p) => p.split(":")).sort((a, b) => b[0].length - a[0].length);

const VOWELS = new Set(["a", "i", "u", "e", "o", "N"]);
const UNVOICED_STOPS = new Set(["k", "t", "p", "ch", "ts"]);
const FRICATIVES = new Set(["s", "sh", "f", "h"]);
const VOICELESS = new Set(["k", "t", "p", "ch", "ts", "s", "sh", "f", "h"]);
const LABIALS = new Set(["p", "b", "m"]);
const CORONALS = new Set(["t", "d", "n", "r", "ts", "ch", "j", "z", "s", "sh"]);
const CASE_PARTICLES = new Set(["が", "を", "に", "で", "と", "も", "の"]);
const NON_PARTICLE_NEXT = new Set(["ん", "ー", "っ", "が", "を", "に", "へ", "の"]);
const CONS_MS = Object.freeze({
  k:55,t:50,p:35,ch:65,ts:65,s:135,sh:130,f:85,h:80,
  r:20,m:45,n:40,N:80,g:35,d:30,b:30,z:45,j:50,v:40,y:25,w:25,
});
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function readingError(token) {
  const error = new Error("DM02: kana reading required for " + JSON.stringify(token));
  error.code = "DM02_READING_REQUIRED";
  error.token = token;
  return error;
}

function normalizeJa(text, readings) {
  let s = String(text ?? "").normalize("NFC").trim();
  // Match a whole ASCII identifier, not a substring of another name.
  s = s.replace(/[A-Za-z0-9_$]+/g, (token) => {
    if (!readings || !Object.hasOwn(readings, token)) throw readingError(token);
    const kana = readings[token];
    if (typeof kana !== "string" || !/^[ぁ-ゖァ-ヶー]+$/u.test(kana) || /^[っッー]/u.test(kana) || /[っッ]$/u.test(kana)) {
      throw readingError(token);
    }
    return kana;
  });
  if (!s) return "";
  for (const [k, v] of KANJI_RULES) if (s.includes(k)) s = s.replaceAll(k, v);
  return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// options.readings maps exact ASCII names to caller-supplied kana. Unknown lexical
// input is an error rather than a successful render of an incomplete utterance.
export function kanaToMoras(text, options = {}) {
  const s = normalizeJa(text, options.readings);
  if (!s) return [];
  const moras = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "、" || ch === "," || /\s/.test(ch)) moras.push({ type: "pause", kind: "comma" });
    else if (ch === "。" || ch === "." || ch === "！" || ch === "!" || ch === "？" || ch === "?")
      moras.push({ type: "pause", kind: "sent", question: ch === "？" || ch === "?" });
    else if (ch === "ー") { if (moras.at(-1)?.type === "mora") moras.at(-1).long = true; }
    else if (ch === "'" || ch === "’") { if (moras.at(-1)?.type === "mora") moras.at(-1).acc = true; }
    else if (ch === "っ") moras.push({ type: "sokuon" });
    else if (ch === "・") moras.push({ type: "bound" });
    else {
      const pair = s.slice(i, i + 2);
      if (KANA_MAP[pair]) { moras.push({ type: "mora", k: pair, syms: [...KANA_MAP[pair]] }); i++; }
      else if (KANA_MAP[ch]) moras.push({ type: "mora", k: ch, syms: [...KANA_MAP[ch]] });
      else {
        const cp = String.fromCodePoint(s.codePointAt(i));
        const han = /^\p{Script=Han}+/u.exec(s.slice(i));
        if (han || (/[\p{L}\p{N}\p{M}\uFFFD]/u.test(cp) && !/\p{Variation_Selector}/u.test(cp))) {
          throw readingError(han?.[0] ?? cp);
        }
        i += cp.length - 1; // Preserve legacy handling of non-lexical punctuation/symbols.
      }
    }
  }
  return moras;
}

function splitClauses(moras) {
  const clauses = [];
  let cur = { items: [], isComma: false, isQuestion: false, pauseAfter: null };
  for (const m of moras) {
    if (m.type === "pause") {
      if (cur.items.some((x) => x.type === "mora")) {
        Object.assign(cur, { isQuestion: Boolean(m.question), isComma: m.kind === "comma", pauseAfter: m.kind });
        clauses.push(cur);
        cur = { items: [], isComma: false, isQuestion: false, pauseAfter: null };
      }
    } else cur.items.push(m);
  }
  if (cur.items.some((x) => x.type === "mora")) clauses.push(cur);
  return clauses;
}

function buildClauseAps(items) {
  const aps = [[]];
  let pendGem = false, lastMora = null;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.type === "bound") { if (aps.at(-1).length) aps.push([]); continue; }
    if (it.type === "sokuon") { if (lastMora) { pendGem = true; lastMora.preGem = true; } continue; }
    const nextK = items.slice(i + 1).find((x) => x.type === "mora")?.k ?? "";
    const curAp = aps.at(-1);
    const m = { k: it.k, syms: [...it.syms], long: Boolean(it.long), acc: Boolean(it.acc), gem: pendGem };
    pendGem = false;
    const isOhayo = m.k === "は" && lastMora?.k === "お" && nextK === "よ";
    const isTopic = (m.k === "は" || m.k === "へ") && !isOhayo && curAp.length >= 1 && !NON_PARTICLE_NEXT.has(nextK);
    if (isTopic) m.syms = m.k === "は" ? ["w", "a"] : ["e"];
    curAp.push(m);
    lastMora = m;
    const rem = items.slice(i + 1).filter((x) => x.type === "mora").length;
    const isCase = CASE_PARTICLES.has(m.k) && curAp.length >= 1 && nextK !== "ん" && nextK !== "ー" && !(m.k === "で" && nextK === "す");
    if ((isTopic || isCase) && rem >= 2) aps.push([]);
  }
  const cleanAps = aps.filter((ap) => ap.length);
  for (const ap of cleanAps) {
    for (let j = 0; j + 1 < ap.length; j++) {
      const a = ap[j], b = ap[j + 1], v = a.syms.at(-1);
      const isTeIi = (a.k === "て" || a.k === "で") && ap[j + 2]?.k === "い";
      const sameV = b.syms.length === 1 && b.k !== "い" && b.syms[0] === v;
      if (!a.long && !b.acc && !b.gem && ((v === "o" && b.k === "う") || (v === "e" && b.k === "い" && !isTeIi) || sameV)) {
        a.long = true; ap.splice(j + 1, 1);
      }
    }
  }
  const flatMoras = cleanAps.flat();
  let prevDev = false;
  for (let i = 0; i < flatMoras.length; i++) {
    const m = flatMoras[i], nxt = flatMoras[i + 1], nx = nxt ? nxt.syms[0] : "";
    if (m.syms[0] === "N") {
      m.syms = [LABIALS.has(nx) ? "m" : CORONALS.has(nx) ? "n" : "N"];
      prevDev = false; continue;
    }
    const lastV = m.syms.at(-1);
    const isPoliteEnd = !nxt && m.k === "す" && (flatMoras[i - 1]?.k === "で" || flatMoras[i - 1]?.k === "ま");
    const canPair = Boolean(nxt) && VOICELESS.has(nx) && !(flatMoras.length <= 2 && i === flatMoras.length - 1);
    const dev = m.syms.length === 2 && VOICELESS.has(m.syms[0]) && (lastV === "i" || lastV === "u") && !m.long && !m.acc && !prevDev && (canPair || isPoliteEnd);
    m.devoiced = dev; prevDev = dev;
  }
  return cleanAps;
}

function buildApPitchNodes(ap, apPeak, totM, isLastAp, cl) {
  const M = ap.length, pNode = new Array(M + 1), accIdx = ap.findIndex((m) => m.acc);
  if (accIdx === 0) {
    pNode[0] = apPeak + 6; pNode[1] = apPeak - 8;
    for (let j = 2; j <= M; j++) pNode[j] = Math.max(232, apPeak - 58 - (j - 2) * 8);
  } else if (accIdx > 0) {
    pNode[0] = apPeak - 46;
    for (let j = 1; j <= accIdx + 1; j++) pNode[j] = pNode[0] + ((apPeak + 6 - pNode[0]) * j) / (accIdx + 1);
    for (let j = accIdx + 2; j <= M; j++) pNode[j] = Math.max(232, apPeak - 36 - (j - accIdx - 2) * 9);
  } else if (M === 1) {
    pNode[0] = apPeak - 6; pNode[1] = Math.max(236, apPeak - 24);
  } else if (M === 2 && totM <= 2) {
    pNode[0] = 322; pNode[1] = 302; pNode[2] = 262;
  } else {
    const nuc = Math.min(M - 1, M <= 3 ? 1 : 2);
    pNode[0] = apPeak - 18; pNode[1] = apPeak + 3;
    for (let j = 2; j <= M; j++) pNode[j] = j <= nuc ? apPeak - 3 * (j - 1) : Math.max(232, apPeak - 20 - (j - nuc - 1) * 8);
  }
  if (isLastAp) {
    if (cl.isQuestion) { pNode[M - 1] = Math.min(pNode[M - 1], 282); pNode[M] = Math.min(362, pNode[M - 1] + 54); }
    else if (cl.isComma) pNode[M] = clamp(pNode[M - 1] - 10, 248, 276);
    else if (totM > 2) pNode[M] = Math.max(232, Math.min(pNode[M], pNode[M - 1] - 16));
  }
  return pNode;
}

export function resolveDemonDm02(text, options = {}) {
  const speed = options.speed ?? 1.0, flat = Boolean(options.flat);
  const clauses = splitClauses(kanaToMoras(text, options));
  if (!clauses.length) throw new Error("resolveDemonDm02: empty text");
  const scaleMs = (ms) => Math.max(10, Math.round(ms / speed / 10) * 10);
  const events = [];

  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci], aps = buildClauseAps(cl.items);
    const totM = aps.reduce((a, ap) => a + ap.length, 0);
    const prevSent = ci > 0 && clauses[ci - 1].pauseAfter === "sent";
    const clTop = ci === 0 ? 354 : prevSent ? 348 - ((ci * 7) % 16) : 300 - ((ci * 11) % 24);
    let cm = 0;
    for (let ai = 0; ai < aps.length; ai++) {
      const ap = aps[ai], M = ap.length, apPeak = Math.max(240, clTop - ai * 26);
      const pNode = buildApPitchNodes(ap, apPeak, totM, ai === aps.length - 1, cl);
      for (let j = 0; j < M; j++) {
        const m = ap[j], isClLast = ai === aps.length - 1 && j === M - 1, isApLast = j === M - 1;
        const uCl = totM > 1 ? cm / (totM - 1) : 0;
        const baseDrv = -26.2 - ai * 1.5 - 8.2 * Math.pow(uCl, 1.12) + 2.8 * Math.sin(Math.PI * Math.pow(uCl, 0.72));
        const vDrv = totM <= 2 ? (cl.isComma ? (cm === 0 ? -27.8 : -30.0) : (cm === 0 ? -26.2 : -29.0))
          : isClLast ? (cl.isQuestion ? clamp(baseDrv, -33.5, -28.5) : cl.isComma ? Math.min(baseDrv - 2.5, -36.5) : Math.min(baseDrv - 5.2, -41.5))
          : (cm === totM - 2 && !cl.isQuestion && !cl.isComma ? baseDrv - 2.6 : baseDrv);
        const p0 = pNode[j], p1 = pNode[j + 1], syms = m.syms;
        const firstUnv = !VOWELS.has(syms[0]) && VOICELESS.has(syms[0]);
        for (let s = 0; s < syms.length; s++) {
          const sym = syms[s], isV = VOWELS.has(sym);
          if (s === 0 && UNVOICED_STOPS.has(sym) && (m.gem || cm > 0)) events.push({ ms: scaleMs(m.gem ? 110 : 50), sym: "sil" });
          if (isV && m.devoiced) { events.push({ ms: scaleMs(50), sym, voiced: false, driveDb: -58.0 }); continue; }
          const isGemFric = m.gem && s === 0 && FRICATIVES.has(sym);
          const durMs = isV ? (sym === "N" ? (m.long ? 130 : 80) : m.long ? 150 : m.preGem ? 55 : isClLast ? 115 : isApLast ? 95 : 85)
            : isGemFric ? (sym === "s" || sym === "sh" ? 205 : 140) : (CONS_MS[sym] ?? 40);
          const ev = { ms: scaleMs(durMs), sym };
          if (!flat) {
            if (isV || !VOICELESS.has(sym)) {
              const split = syms.length > 1 && !firstUnv ? (s === 0 ? [p0, p0 + (p1 - p0) * 0.25] : [p0 + (p1 - p0) * 0.25, p1]) : [p0, p1];
              ev.f0 = split[0]; ev.f0End = split[1]; ev.driveDb = vDrv;
            } else ev.driveDb = -44.2;
          }
          events.push(ev);
        }
        cm++;
      }
    }
    if (ci + 1 < clauses.length && cl.pauseAfter) {
      if (cl.pauseAfter === "comma") events.push({ ms: scaleMs(60), sym: "sil" }, { ms: scaleMs(70), sym: "br", driveDb: -42.5 }, { ms: scaleMs(60), sym: "sil" });
      else events.push({ ms: scaleMs(90), sym: "sil" }, { ms: scaleMs(70), sym: "br", driveDb: -42.5 }, { ms: scaleMs(100), sym: "sil" });
    }
  }
  return buildDm02FromGestures(events, { leadMs: options.leadMs ?? 60, tailMs: options.tailMs ?? 80 });
}

export function synthesizeDemonDm02(text, options = {}) {
  const dm02 = resolveDemonDm02(text, options);
  const pcm = decodeDm02(dm02, { seed: options.seed ?? 20260419 });
  return { dm02, pcm, sr: DM02_SR, hop: DM02_HOP };
}
