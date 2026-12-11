/**
 * koe_script.mjs — 声スクリプト (KoeScript v0.6.0 Japanese Frontend, Fujisaki Prosody & Vector Keyframe Compiler)
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB external audio, 0 KB neural weights.
 *
 * v0.6.0 Core Advances:
 *   1. Clean-Room Japanese Frontend:
 *      - Everyday Kanji -> Hiragana lexicon (天気->てんき, 今日->きょう, etc.)
 *      - Particle & greeting normalization (こんにちは->こんにちわ, こんばんは->こんばんわ, 助詞 は->わ / へ->え)
 *      - Tokyo-standard High-Vowel Devoicing (/i, u/ between voiceless consonants + です/ます/した copula endings,
 *        with consecutive-devoicing prevention)
 *      - Natural intrinsic & prosodic mora timing (vowel openness, consonant manner, pre-boundary lengthening)
 *   2. Authentic Fujisaki Mathematical F0 Model (Command-Response 2nd-Order Critically Damped Laryngeal Filter):
 *      - ln F0(t) = ln Fb + sum Ap_i * Gp(t - T0_i) + sum Aa_j * [Ga(t - T1_j) - Ga(t - T2_j)]
 *      - Gp(t) = alpha^2 * t * exp(-alpha * t),  Ga(t) = min(gamma, 1 - (1 + beta * t) * exp(-beta * t))
 *      - Maps accent kernel `'`, particle minor phrase boundaries, question rise `？`, and Voice CSS `swing` / `tail`
 */

import {
  parseVoiceCss,
  resolveCascadedStyle
} from './voice_css.mjs';

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

const DIGRAPH_MAP = {
  'きゃ': ['ky', 'a'], 'きゅ': ['ky', 'u'], 'きょ': ['ky', 'o'],
  'ぎゃ': ['gy', 'a'], 'ぎゅ': ['gy', 'u'], 'ぎょ': ['gy', 'o'],
  'しゃ': ['sh', 'a'], 'しゅ': ['sh', 'u'], 'しょ': ['sh', 'o'], 'しぇ': ['sh', 'e'],
  'じゃ': ['j',  'a'], 'じゅ': ['j',  'u'], 'じょ': ['j',  'o'], 'じぇ': ['j',  'e'],
  'ちゃ': ['ch', 'a'], 'ちゅ': ['ch', 'u'], 'ちょ': ['ch', 'o'], 'ちぇ': ['ch', 'e'],
  'にゃ': ['ny', 'a'], 'にゅ': ['ny', 'u'], 'にょ': ['ny', 'o'],
  'ひゃ': ['hy', 'a'], 'ひゅ': ['hy', 'u'], 'ひょ': ['hy', 'o'],
  'びゃ': ['by', 'a'], 'びゅ': ['by', 'u'], 'びょ': ['by', 'o'],
  'ぴゃ': ['py', 'a'], 'ぴゅ': ['py', 'u'], 'ぴょ': ['py', 'o'],
  'みゃ': ['my', 'a'], 'みゅ': ['my', 'u'], 'みょ': ['my', 'o'],
  'りゃ': ['ry', 'a'], 'りゅ': ['ry', 'u'], 'りょ': ['ry', 'o'],
  'ふぁ': ['f',  'a'], 'ふぃ': ['f',  'i'], 'ふぇ': ['f',  'e'], 'ふぉ': ['f',  'o'],
  'てぃ': ['t',  'i'], 'でぃ': ['d',  'i'], 'とぅ': ['t',  'u'], 'どぅ': ['d',  'u'],
  'うぃ': ['w',  'i'], 'うぇ': ['w',  'e'], 'うぉ': ['w',  'o'],
  'つぁ': ['ts', 'a'], 'つぃ': ['ts', 'i'], 'つぇ': ['ts', 'e'], 'つぉ': ['ts', 'o']
};

const MONO_MAP = {
  'あ': ['', 'a'], 'い': ['', 'i'], 'う': ['', 'u'], 'え': ['', 'e'], 'お': ['', 'o'],
  'ぁ': ['', 'a'], 'ぃ': ['', 'i'], 'ぅ': ['', 'u'], 'ぇ': ['', 'e'], 'ぉ': ['', 'o'],
  'か': ['k', 'a'], 'き': ['ky', 'i'], 'く': ['k', 'u'], 'け': ['k', 'e'], 'こ': ['k', 'o'],
  'が': ['g', 'a'], 'ぎ': ['gy', 'i'], 'ぐ': ['g', 'u'], 'げ': ['g', 'e'], 'ご': ['g', 'o'],
  'さ': ['s', 'a'], 'し': ['sh', 'i'], 'す': ['s', 'u'], 'せ': ['s', 'e'], 'そ': ['s', 'o'],
  'ざ': ['z', 'a'], 'じ': ['j',  'i'], 'ず': ['z', 'u'], 'ぜ': ['z', 'e'], 'ぞ': ['z', 'o'],
  'た': ['t', 'a'], 'ち': ['ch', 'i'], 'つ': ['ts', 'u'], 'て': ['t', 'e'], 'と': ['t', 'o'],
  'だ': ['d', 'a'], 'ぢ': ['j',  'i'], 'づ': ['z', 'u'], 'で': ['d', 'e'], 'ど': ['d', 'o'],
  'な': ['n', 'a'], 'に': ['ny', 'i'], 'ぬ': ['n', 'u'], 'ね': ['n', 'e'], 'の': ['n', 'o'],
  'は': ['h', 'a'], 'ひ': ['hy', 'i'], 'ふ': ['f', 'u'], 'へ': ['h', 'e'], 'ほ': ['h', 'o'],
  'ば': ['b', 'a'], 'び': ['by', 'i'], 'ぶ': ['b', 'u'], 'べ': ['b', 'e'], 'ぼ': ['b', 'o'],
  'ぱ': ['p', 'a'], 'ぴ': ['py', 'i'], 'ぷ': ['p', 'u'], 'ぺ': ['p', 'e'], 'ぽ': ['p', 'o'],
  'ま': ['m', 'a'], 'み': ['my', 'i'], 'む': ['m', 'u'], 'め': ['m', 'e'], 'も': ['m', 'o'],
  'や': ['y', 'a'], 'ゆ': ['y', 'u'], 'よ': ['y', 'o'],
  'ゃ': ['y', 'a'], 'ゅ': ['y', 'u'], 'ょ': ['y', 'o'],
  'ら': ['r', 'a'], 'り': ['ry', 'i'], 'る': ['r', 'u'], 'れ': ['r', 'e'], 'ろ': ['r', 'o'],
  'わ': ['w', 'a'], 'を': ['', 'o'], 'ゔ': ['b', 'u']
};

const VOICELESS_CONS = new Set([
  'k', 'ky', 's', 'sh', 't', 'ch', 'ts', 'h', 'hy', 'f', 'p', 'py'
]);

// Sub-phoneme physical durations (ms): softened intervocalic closures + natural consonant timing
export const CONS_TIMING = {
  '':  { manner: 'vowel', cloMs: 0,  noiMs: 0 },
  k:   { manner: 'stop',  cloMs: 22, noiMs: 9,  voiced: false, air: 'k' },
  ky:  { manner: 'stop',  cloMs: 22, noiMs: 11, voiced: false, air: 'ky', glide: 'i' },
  g:   { manner: 'stop',  cloMs: 20, noiMs: 6,  voiced: true,  air: 'k' },
  gy:  { manner: 'stop',  cloMs: 20, noiMs: 7,  voiced: true,  air: 'ky', glide: 'i' },
  t:   { manner: 'stop',  cloMs: 22, noiMs: 8,  voiced: false, air: 't' },
  d:   { manner: 'stop',  cloMs: 18, noiMs: 5,  voiced: true,  air: 't' },
  p:   { manner: 'stop',  cloMs: 24, noiMs: 7,  voiced: false, air: 'p' },
  py:  { manner: 'stop',  cloMs: 24, noiMs: 8,  voiced: false, air: 'p',  glide: 'i' },
  b:   { manner: 'stop',  cloMs: 18, noiMs: 5,  voiced: true,  air: 'p' },
  by:  { manner: 'stop',  cloMs: 18, noiMs: 6,  voiced: true,  air: 'p',  glide: 'i' },
  s:   { manner: 'fric',  cloMs: 0,  noiMs: 48, voiced: false, air: 's' },
  sh:  { manner: 'fric',  cloMs: 0,  noiMs: 50, voiced: false, air: 'sh', glide: 'i' },
  z:   { manner: 'fric',  cloMs: 0,  noiMs: 36, voiced: true,  air: 's' },
  j:   { manner: 'fric',  cloMs: 8,  noiMs: 34, voiced: true,  air: 'sh', glide: 'i' },
  ts:  { manner: 'affr',  cloMs: 20, noiMs: 32, voiced: false, air: 'ts' },
  ch:  { manner: 'affr',  cloMs: 20, noiMs: 34, voiced: false, air: 'ch', glide: 'i' },
  h:   { manner: 'aspir', cloMs: 0,  noiMs: 34, voiced: false, air: 'h' },
  hy:  { manner: 'fric',  cloMs: 0,  noiMs: 42, voiced: false, air: 'hy', glide: 'i' },
  f:   { manner: 'fric',  cloMs: 0,  noiMs: 40, voiced: false, air: 'f' },
  m:   { manner: 'nasal', cloMs: 34, noiMs: 0 },
  my:  { manner: 'nasal', cloMs: 34, noiMs: 0,  glide: 'i' },
  n:   { manner: 'nasal', cloMs: 32, noiMs: 0 },
  ny:  { manner: 'nasal', cloMs: 34, noiMs: 0,  glide: 'i' },
  r:   { manner: 'tap',   cloMs: 15, noiMs: 0 },
  ry:  { manner: 'tap',   cloMs: 15, noiMs: 0,  glide: 'i' },
  y:   { manner: 'glide', cloMs: 0,  noiMs: 0,  glide: 'i' },
  w:   { manner: 'glide', cloMs: 0,  noiMs: 0,  glide: 'w' }
};

// 100% Clean-Room Original Everyday Japanese Kanji -> Kana Lexicon (sorted longest-first at init)
const CLEAN_KANJI_LEXICON = [
  ['おはようございます', 'おはようございます'],
  ['ありがとうございます', 'ありがとうございます'],
  ['よろしくお願いします', 'よろしくおねがいします'],
  ['大丈夫', 'だいじょうぶ'], ['行く', 'いく'], ['来る', 'くる'], ['見る', 'みる'], ['言う', 'いう'], ['聞く', 'きく'], ['話す', 'はなす'], ['歌う', 'うたう'], ['笑う', 'わらう'], ['思う', 'おもう'], ['知る', 'しる'], ['出る', 'でる'], ['入る', 'はいる'], ['歩く', 'あるく'], ['走る', 'はしる'], ['飛ぶ', 'とぶ'], ['鳴る', 'なる'], ['作る', 'つくる'], ['書く', 'かく'], ['読む', 'よむ'], ['一生懸命', 'いっしょうけんめい'], ['不思議', 'ふしぎ'],
  ['天気予報', 'てんきよほう'], ['青空', 'あおぞら'], ['星空', 'ほしぞら'],
  ['今日', 'きょう'], ['明日', 'あした'], ['昨日', 'きのう'], ['毎日', 'まいにち'],
  ['今朝', 'けさ'], ['今夜', 'こんや'], ['今週', 'こんしゅう'], ['来週', 'らいしゅう'],
  ['天気', 'てんき'], ['元気', 'げんき'], ['気持ち', 'きもち'], ['気分', 'きぶん'],
  ['空気', 'くうき'], ['雰囲気', 'ふんいき'], ['本気', 'ほんき'], ['人気', 'にんき'],
  ['本当', 'ほんとう'], ['時間', 'じかん'], ['瞬間', 'しゅんかん'], ['空間', 'くうかん'],
  ['人間', 'にんげん'], ['世界', 'せかい'], ['未来', 'みらい'], ['自然', 'しぜん'],
  ['言葉', 'ことば'], ['音楽', 'おんがく'], ['歌声', 'うたごえ'], ['音声', 'おんせい'],
  ['発音', 'はつおん'], ['母音', 'ぼいん'], ['子音', 'しいん'], ['韻律', 'いんりつ'],
  ['波形', 'はけい'], ['周波数', 'しゅうはすう'], ['倍音', 'ばいおん'], ['声帯', 'せいたい'],
  ['声道', 'せいどう'], ['呼吸', 'こきゅう'], ['吐息', 'といき'], ['囁き', 'ささやき'],
  ['物語', 'ものがたり'], ['冒険', 'ぼうけん'], ['約束', 'やくそく'], ['秘密', 'ひみつ'],
  ['笑顔', 'えがお'], ['涙', 'なみだ'], ['希望', 'きぼう'], ['勇気', 'ゆうき'],
  ['最高', 'さいこう'], ['素敵', 'すてき'], ['綺麗', 'きれい'], ['可愛い', 'かわいい'],
  ['楽しい', 'たのしい'], ['嬉しい', 'うれしい'], ['優しい', 'やさしい'], ['新しい', 'あたらしい'],
  ['懐かしい', 'なつかしい'], ['素晴らしい', 'すばらしい'], ['面白い', 'おもしろい'],
  ['暖かい', 'あたたかい'], ['温かい', 'あたたかい'], ['涼しい', 'すずしい'], ['眩しい', 'まぶしい'],
  ['静か', 'しずか'], ['穏やか', 'おだやか'], ['鮮やか', 'あざやか'], ['滑らか', 'なめらか'],
  ['一緒', 'いっしょ'], ['全部', 'ぜんぶ'], ['最初', 'さいしょ'], ['最後', 'さいご'],
  ['準備', 'じゅんび'], ['完成', 'かんせい'], ['実験', 'じっけん'], ['成功', 'せいこう'],
  ['先生', 'せんせい'], ['皆さん', 'みなさん'], ['友達', 'ともだち'], ['仲間', 'なかま'],
  ['太陽', 'たいよう'], ['朝日', 'あさひ'], ['夕日', 'ゆうひ'], ['月明かり', 'つきあかり'],
  ['散歩', 'さんぽ'], ['旅行', 'りょこう'], ['電車', 'でんしゃ'], ['部屋', 'へや'],
  ['珈琲', 'こーひー'], ['お茶', 'おちゃ'], ['ご飯', 'ごはん'], ['朝ごはん', 'あさごはん'],
  ['私', 'わたし'], ['僕', 'ぼく'], ['俺', 'おれ'], ['君', 'きみ'], ['皆', 'みんな'],
  ['誰', 'だれ'], ['何', 'なに'], ['今', 'いま'], ['前', 'まえ'], ['後', 'あと'],
  ['上', 'うえ'], ['下', 'した'], ['中', 'なか'], ['外', 'そと'], ['隣', 'となり'],
  ['朝', 'あさ'], ['昼', 'ひる'], ['夕', 'ゆう'], ['夜', 'よる'], ['春', 'はる'],
  ['夏', 'なつ'], ['秋', 'あき'], ['冬', 'ふゆ'], ['空', 'そら'], ['海', 'うみ'],
  ['山', 'やま'], ['川', 'かわ'], ['風', 'かぜ'], ['雨', 'あめ'], ['雪', 'ゆき'],
  ['雲', 'くも'], ['光', 'ひかり'], ['影', 'かげ'], ['花', 'はな'], ['星', 'ほし'],
  ['月', 'つき'], ['木', 'き'], ['森', 'もり'], ['道', 'みち'], ['街', 'まち'],
  ['家', 'いえ'], ['窓', 'まど'], ['扉', 'とびら'], ['声', 'こえ'], ['音', 'おと'],
  ['歌', 'うた'], ['心', 'こころ'], ['夢', 'ゆめ'], ['愛', 'あい'], ['力', 'ちから'],
  ['目', 'め'], ['耳', 'みみ'], ['口', 'くち'], ['手', 'て'], ['足', 'あし'],
  ['顔', 'かお'], ['頭', 'あたま'], ['体', 'からだ'], ['息', 'いき'], ['話', 'はなし'],
  ['人', 'ひと'], ['方', 'かた'], ['事', 'こと'], ['物', 'もの'], ['時', 'とき'],
  ['所', 'ところ'], ['気', 'き'], ['日', 'ひ'], ['年', 'とし']
].sort((a, b) => b[0].length - a[0].length);

const ASCII_WORD_KANA = {
  koescript: 'こえすくりぷと', koe1: 'こえわん', koe: 'こえ',
  llm: 'えるえるえむ', css: 'しーえすえす', svg: 'えすぶいじー',
  tts: 'てぃーてぃーえす', js: 'じぇいえす', ai: 'えーあい',
  wav: 'わぶ', ok: 'おっけー'
};

const ASCII_LETTER_KANA = {
  a:'えー', b:'びー', c:'しー', d:'でぃー', e:'いー', f:'えふ', g:'じー',
  h:'えいち', i:'あい', j:'じぇい', k:'けー', l:'える', m:'えむ', n:'えぬ',
  o:'おー', p:'ぴー', q:'きゅー', r:'あーる', s:'えす', t:'てぃー',
  u:'ゆー', v:'ぶい', w:'だぶりゅー', x:'えっくす', y:'わい', z:'ぜっと'
};

function intToJapaneseKana(n) {
  if (n === 0) return 'ぜろ';
  if (n < 0 || n > 99999) return String(n);
  const d = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  let res = '';
  const man = Math.floor(n / 10000);
  if (man > 0) { res += d[man] + 'まん'; n %= 10000; }
  const sen = Math.floor(n / 1000);
  if (sen > 0) {
    res += (sen === 1 ? 'せん' : sen === 3 ? 'さんぜん' : sen === 8 ? 'はっせん' : d[sen] + 'せん');
    n %= 1000;
  }
  const hyaku = Math.floor(n / 100);
  if (hyaku > 0) {
    res += (hyaku === 1 ? 'ひゃく' : hyaku === 3 ? 'さんびゃく' : hyaku === 6 ? 'ろっぴゃく' : hyaku === 8 ? 'はっぴゃく' : d[hyaku] + 'ひゃく');
    n %= 100;
  }
  const juu = Math.floor(n / 10);
  if (juu > 0) { res += (juu === 1 ? 'じゅう' : d[juu] + 'じゅう'); n %= 10; }
  if (n > 0) res += d[n];
  return res;
}

/**
 * Normalize spoken Japanese chunk:
 *   1. Clean-room Kanji -> Hiragana conversion
 *   2. Katakana -> Hiragana
 *   3. Greeting & Particle pronunciation rules:
 *      - こんにちは -> こんにちわ, こんばんは -> こんばんわ
 *      - Topic particle は -> わ (わたしは, きょうは, では, には, とは, <word>は、, etc.)
 *      - Directional particle へ -> え (ここへ, みらいへ, <place>へいく, <place>へ、, etc.)
 */
export function normalizeJapaneseText(chunk) {
  let s = chunk;

  // 0. Orthographic Kanji + Particle は/へ disambiguation BEFORE Kanji->Kana conversion
  // (e.g. 花は -> 花わ, 私は -> 私わ, 未来へ -> 未来え, 部屋へ -> 部屋え, while preserving lexical はな / へや!)
  s = s.replace(/([一-龯々〆ヵヶ])は(?!ず)/g, '$1わ');
  s = s.replace(/([一-龯々〆ヵヶ])へ/g, '$1え');

  // 1. Kanji compound & single-character replacement
  for (const [kanji, kana] of CLEAN_KANJI_LEXICON) {
    if (s.includes(kanji)) s = s.split(kanji).join(kana);
  }

  // 2. Katakana -> Hiragana
  let hira = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      hira += String.fromCharCode(code - 0x60);
    } else {
      hira += s[i];
    }
  }
  s = hira;

  // 3. Fixed greetings
  s = s.replace(/こんにちは/g, 'こんにちわ');
  s = s.replace(/こんばんは/g, 'こんばんわ');

  // 4. Topic / contrastive particle は -> わ
  // 4a. Unambiguous pronoun / temporal / compound-particle stems followed by は
  s = s.replace(
    /(わたし|わたくし|ぼく|おれ|きみ|あなた|かれ|かのじょ|みんな|みなさん|せんせい|これ|それ|あれ|どれ|ここ|そこ|あそこ|どこ|きょう|あした|きのう|こんや|いま|じつ|ほんとう|てんき|こえ|おと|では|には|とは|からは|までは|よりかは|っては)は(?![ぁ-ん]?ー)/g,
    (_, stem) => {
      // Note: stems like では/には already include は at end if matched directly; handle separately below
      return stem + 'わ';
    }
  );
  s = s.replace(/(で|に|と|から|まで|より|って|として|について|にとって)は(?=[、。！？!?\s　]|[^ぁ-ん]|$|[ぁ-ん])/g, '$1わ');
  // Prevent turning lexical words like でわる/にわとり/とわ when at start of a word: refine compound particle rule
  // Actually let's apply precise boundary-aware particle rules:
  // Re-run cleanly from `hira` after greetings so lexical words like にわ/ではな stay exact!
  s = hira
    .replace(/こんにちは/g, 'こんにちわ')
    .replace(/こんばんは/g, 'こんばんわ');

  // Explicit pronoun/time/topic nouns + は -> わ
  s = s.replace(
    /(わたし|わたくし|ぼく|おれ|きみ|あなた|かれ|かのじょ|みんな|みなさん|せんせい|これ|それ|あれ|どれ|ここ|そこ|あそこ|どこ|きょう|あした|きのう|けさ|こんや|いま|じつ|ほんとう|てんき|げんき|こえ|おと|わたし達|ぼく達)は/g,
    '$1わ'
  );
  // Compound particles では / には / とは / からは / までは / っては before pause, punctuation, or common predicates
  s = s.replace(
    /(から|まで|より|って|として|について|にとって)は/g,
    '$1わ'
  );
  s = s.replace(
    /(^|[、。！？!?\s　])(で|に|と)は/g,
    '$1$2わ'
  );
  s = s.replace(
    /([ぁ-ん]{2,})(で|に)は(?=[、。！？!?\s　]|ない|なかっ|あり|あっ|いき|いけ|でき)/g,
    '$1$2わ'
  );
  // Any ≥2-mora hiragana word followed by は right before comma, whitespace, or phrase break (excluding はは / あはは / うわは)
  s = s.replace(
    /([ぁ-ん]{2,})は(?=[、。！？!?,.\s　]|$)/g,
    (full, stem) => (/(?:^|あ|う|わ)は$/.test(stem) ? full : `${stem}わ`)
  );

  // 5. Directional particle へ -> え
  s = s.replace(
    /(ここ|そこ|あそこ|どこ|まえ|うしろ|うえ|した|なか|そと|みぎ|ひだり|みらい|せかい|あした|むこう|さき|いえ|へや|そら|うみ|やま|まち)へ/g,
    '$1え'
  );
  s = s.replace(
    /([ぁ-ん]{2,})へ(?=[、。！？!?,.\s　]|$|(?:い|ゆ)(?:く|き|け|こ|った)|むか(?:う|っ)|すす(?:む|め)|かえ(?:る|っ)|くる|きた)/g,
    '$1え'
  );

  return s;
}

// Convert spoken surface text outside (), [], @kf{...} blocks into normalized Hiragana!
export function toHiragana(text) {
  let out = '';
  let plainBuf = '';
  let i = 0;

  const flushPlain = () => {
    if (!plainBuf) return;
    out += normalizeJapaneseText(plainBuf);
    plainBuf = '';
  };

  while (i < text.length) {
    if (text.slice(i, i + 3) === '@kf') {
      let j = i + 3;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '{') {
        flushPlain();
        let depth = 0;
        while (j < text.length) {
          if (text[j] === '{') depth++;
          else if (text[j] === '}') { depth--; if (depth === 0) { j++; break; } }
          j++;
        }
        out += text.slice(i, j);
        i = j;
        continue;
      }
    }
    const ch = text[i];
    if (ch === '(' || ch === '[') {
      flushPlain();
      const close = ch === '(' ? ')' : ']';
      let depth = 0, j = i;
      while (j < text.length) {
        if (text[j] === ch) depth++;
        else if (text[j] === close) { depth--; if (depth === 0) { j++; break; } }
        j++;
      }
      out += text.slice(i, j);
      i = j;
      continue;
    }
    // Preserve inline modifiers/markers as boundaries so particle rules see them cleanly
    if (ch === '_' || ch === '|' || ch === '\'' || ch === '’' || ch === '↓') {
      flushPlain();
      out += ch;
      i++;
      continue;
    }
    // Spoken numbers outside modifiers
    const numM = text.slice(i).match(/^\d{1,5}/);
    if (numM) {
      plainBuf += intToJapaneseKana(parseInt(numM[0], 10));
      i += numM[0].length;
      continue;
    }
    // Spoken ASCII words/acronyms outside @directives/$motifs
    if (/[a-zA-Z]/.test(ch) && (i === 0 || (text[i - 1] !== '@' && text[i - 1] !== '$' && text[i - 1] !== '.'))) {
      const wM = text.slice(i).match(/^[a-zA-Z0-9]+/);
      if (wM) {
        const wLow = wM[0].toLowerCase();
        if (ASCII_WORD_KANA[wLow]) {
          plainBuf += ASCII_WORD_KANA[wLow];
        } else {
          for (const c of wLow) plainBuf += ASCII_LETTER_KANA[c] || '';
        }
        i += wM[0].length;
        continue;
      }
    }
    plainBuf += ch;
    i++;
  }
  flushPlain();
  return out;
}

// Parse inline modifier tuple like (340ms, -1st->+6st, +2dB, air=0.4, .soft, ~vib(6Hz, 0.4st))
function parseInlineParen(parenBody) {
  const mod = {
    dtMs: null,
    dtScale: 1.0,
    semiStart: null,
    semiEnd: null,
    gainDeltaDb: 0.0,
    airOverride: null,
    voicingOverride: null,
    vibRateHz: null,
    vibDepthSemi: null,
    classes: [],
    decls: []
  };
  if (!parenBody) return mod;

  const parts = [];
  let depth = 0, cur = '';
  for (let i = 0; i < parenBody.length; i++) {
    const ch = parenBody[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());

  for (const p of parts) {
    if (!p) continue;
    if (p.startsWith('.')) {
      for (const cls of p.split('.').filter(Boolean)) mod.classes.push(cls);
      continue;
    }
    if (p.startsWith('~vib')) {
      const m = p.match(/^~vib(?:\(([^)]*)\))?$/i);
      if (m && m[1]) {
        const vp = m[1].split(/[,\s]+/).filter(Boolean);
        if (vp[0]) mod.vibRateHz = parseFloat(vp[0]) || 5.5;
        if (vp[1]) mod.vibDepthSemi = parseFloat(vp[1]) || 0.38;
      } else {
        mod.vibRateHz = 5.5;
        mod.vibDepthSemi = 0.38;
      }
      continue;
    }
    const glideM = p.match(/^([+-]?\d+\.?\d*)\s*st\s*->\s*([+-]?\d+\.?\d*)\s*st$/i);
    if (glideM) {
      mod.semiStart = parseFloat(glideM[1]);
      mod.semiEnd = parseFloat(glideM[2]);
      continue;
    }
    const semiM = p.match(/^([+-]?\d+\.?\d*)\s*st$/i);
    if (semiM) {
      const v = parseFloat(semiM[1]);
      mod.semiStart = v;
      mod.semiEnd = v;
      continue;
    }
    const msM = p.match(/^(?:dt\s*=\s*)?(\*?\d+\.?\d*)\s*(ms|s)?$/i);
    if (msM && (msM[2] || p.startsWith('dt'))) {
      const raw = msM[1];
      const unit = (msM[2] || 'ms').toLowerCase();
      if (raw.startsWith('*')) {
        mod.dtScale *= parseFloat(raw.slice(1)) || 1.0;
      } else {
        const val = parseFloat(raw);
        mod.dtMs = unit === 's' ? val * 1000.0 : val;
      }
      continue;
    }
    const dbM = p.match(/^([+-]?\d+\.?\d*)\s*db$/i);
    if (dbM) {
      mod.gainDeltaDb += parseFloat(dbM[1]);
      continue;
    }
    const kvM = p.match(/^([a-zA-Z_-]+)\s*[:=]\s*(.+)$/);
    if (kvM) {
      const k = kvM[1].toLowerCase();
      const v = kvM[2].trim();
      if (k === 'air' || k === 'breath') mod.airOverride = clamp(parseFloat(v), 0.0, 1.0);
      else if (k === 'v' || k === 'voicing') mod.voicingOverride = clamp(parseFloat(v), 0.0, 1.0);
      else if (k === 'dt') {
        if (v.startsWith('*')) mod.dtScale *= parseFloat(v.slice(1)) || 1.0;
        else mod.dtMs = v.endsWith('s') && !v.endsWith('ms') ? parseFloat(v) * 1000.0 : parseFloat(v);
      } else {
        mod.decls.push([k, v]);
      }
    }
  }
  return mod;
}

// Expand $motif references and |: ... :|*N(drift) musical repeat bars!
function expandMotifsAndRepeats(bodyText, motifs, depth = 0) {
  if (depth > 12) return bodyText;
  let s = bodyText;

  s = s.replace(/\$([a-zA-Z0-9_-]+)/g, (_, name) => {
    return motifs.has(name) ? ` ${motifs.get(name)} ` : '';
  });

  const repRe = /\|:((?:(?!\|:)[\s\S])*?):\|\s*(?:\*\s*(\d+))?(?:\(([^)]*)\))?/;
  while (repRe.test(s)) {
    s = s.replace(repRe, (_, inner, countStr, driftBody) => {
      const count = clamp(parseInt(countStr || '2', 10), 1, 16);
      const driftDecls = [];
      if (driftBody) {
        for (const part of driftBody.split(',')) {
          const kv = part.split(/[:=]/);
          if (kv.length === 2) driftDecls.push([kv[0].trim(), kv[1].trim()]);
        }
      }
      const chunks = [];
      for (let r = 0; r < count; r++) {
        if (r === 0 || driftDecls.length === 0) {
          chunks.push(inner.trim());
        } else {
          const stepProps = driftDecls.map(([k, v]) => {
            const mAdd = v.match(/^([+-]\d+\.?\d*)([a-zA-Z%]*)$/);
            if (mAdd) {
              const scaled = +(parseFloat(mAdd[1]) * r).toFixed(3);
              return `${k}=${scaled >= 0 ? '+' : ''}${scaled}${mAdd[2]}`;
            }
            const mMul = v.match(/^\*(\d+\.?\d*)$/);
            if (mMul) {
              const scaled = +Math.pow(parseFloat(mMul[1]), r).toFixed(4);
              return `${k}=*${scaled}`;
            }
            return `${k}=${v}`;
          });
          chunks.push(`[${stepProps.join(', ')}]{${inner.trim()}}`);
        }
      }
      return chunks.join(' | ');
    });
  }

  if (/\$[a-zA-Z0-9_-]+/.test(s) && depth < 12) {
    return expandMotifsAndRepeats(s, motifs, depth + 1);
  }
  return s;
}

// Parse explicit @kf { ... } vector keyframe block
function parseExplicitKfBlock(blockText, style) {
  const kfs = [];
  const lines = blockText.split(/[;\n]+/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    const tokens = line.match(/(?:~vib\([^)]*\)|[^\s]+)/g);
    if (!tokens || tokens.length < 2) continue;

    const dtStr = tokens[0].toLowerCase();
    const dtMs = clamp(
      dtStr.endsWith('s') && !dtStr.endsWith('ms') ? parseFloat(dtStr) * 1000.0 : parseFloat(dtStr),
      2.0,
      4000.0
    );
    if (!Number.isFinite(dtMs)) continue;

    const shapeTok = tokens[1];
    let vowelStart = 'a', vowelEnd = 'a', kind = 'vowel', airKey = null;
    if (shapeTok === '_' || shapeTok === 'sil' || shapeTok === 'pause') {
      kind = 'silence';
    } else if (shapeTok.endsWith('_burst')) {
      kind = 'burst';
      airKey = shapeTok.replace(/_burst$/, '');
    } else if (shapeTok.endsWith('_fric')) {
      kind = 'fric';
      airKey = shapeTok.replace(/_fric$/, '');
    } else if (shapeTok.includes('->')) {
      const [s0, s1] = shapeTok.split('->');
      vowelStart = s0.trim() || 'a';
      vowelEnd = s1.trim() || vowelStart;
    } else {
      vowelStart = shapeTok;
      vowelEnd = shapeTok;
    }

    let f0Start = kind === 'vowel' ? style.pitchHz : 0.0;
    let f0End = f0Start;
    let gainDb = style.gainDb;
    let voicing = kind === 'vowel' ? style.voicing : 0.0;
    let air = kind === 'vowel' ? style.breath : (kind === 'silence' ? 0.0 : 0.78);
    let curve = 'smooth';
    let vibRateHz = 0.0, vibDepthSemi = 0.0;

    for (let ti = 2; ti < tokens.length; ti++) {
      const t = tokens[ti];
      if (/^(step|linear|smooth|easein|easeout)$/i.test(t)) {
        curve = t.toLowerCase();
      } else if (t.startsWith('~vib')) {
        const pm = parseInlineParen(t);
        vibRateHz = pm.vibRateHz ?? style.vibRateHz;
        vibDepthSemi = pm.vibDepthSemi ?? style.vibDepthSemi;
      } else if (/hz$/i.test(t)) {
        if (t.includes('->')) {
          const [h0, h1] = t.split('->');
          f0Start = parseFloat(h0);
          f0End = parseFloat(h1);
        } else {
          f0Start = parseFloat(t);
          f0End = f0Start;
        }
      } else if (/db$/i.test(t)) {
        gainDb = style.gainDb + parseFloat(t);
      } else if (/^(v|voicing)=/i.test(t)) {
        voicing = clamp(parseFloat(t.split('=')[1]), 0.0, 1.0);
      } else if (/^(air|breath)=/i.test(t)) {
        air = clamp(parseFloat(t.split('=')[1]), 0.0, 1.0);
      }
    }

    kfs.push({
      dtMs,
      kind,
      vowelStart,
      vowelEnd,
      airKey,
      f0StartHz: f0Start,
      f0EndHz: f0End,
      gainDb,
      voicing,
      air,
      tractErb: style.tractErb,
      silkDb: style.silkDb,
      shimmer: style.shimmer,
      hariDb: style.hariDb,
      vibRateHz,
      vibDepthSemi,
      curve,
      sourceLabel: `@kf:${shapeTok}`
    });
  }
  return kfs;
}

function parseBracketSelector(specText) {
  const classes = [];
  const decls = [];
  for (const part of specText.split(',')) {
    const s = part.trim();
    if (!s) continue;
    if (s.startsWith('.')) {
      for (const c of s.split('.').filter(Boolean)) classes.push(c);
    } else if (s.includes('=') || s.includes(':')) {
      const idx = s.search(/[:=]/);
      decls.push([s.slice(0, idx).trim(), s.slice(idx + 1).trim()]);
    } else {
      classes.push(s);
    }
  }
  return { classes, decls };
}

/**
 * Authentic Fujisaki Command-Response Prosody Model (Pure Analytical 2nd-Order Critically Damped Filters)
 *
 *   Gp(t) = alpha^2 * t * exp(-alpha * t)                 for t >= 0  (Phrase impulse response)
 *   Ga(t) = min(gamma, 1 - (1 + beta * t) * exp(-beta*t)) for t >= 0  (Accent step response)
 *   ln F0(t) = ln Fb + sum Ap_i * Gp(t - T0_i) + sum Aa_j * [Ga(t - T1_j) - Ga(t - T2_j)]
 */
export function fujisakiGp(tSec, alpha = 3.1) {
  if (tSec <= 0.0) return 0.0;
  const at = alpha * tSec;
  return alpha * at * Math.exp(-at);
}

export function fujisakiGa(tSec, beta = 20.0, gamma = 0.90) {
  if (tSec <= 0.0) return 0.0;
  const bt = beta * tSec;
  const resp = 1.0 - (1.0 + bt) * Math.exp(-bt);
  return resp > gamma ? gamma : resp;
}

/**
 * Build Fujisaki Phrase & Accent commands for a breath group of moras and return an exact
 * continuous F0 evaluator `evalF0Hz(tMs, basePitchHz)` + structured command trace.
 */
export function buildFujisakiPhraseModel(moras, phraseStyle, punctType) {
  const nMoras = moras.length;
  const totalDurSec = moras.reduce((acc, m) => acc + m.durMs, 0) / 1000.0;
  const swingScale = clamp(phraseStyle.swingSemi / 6.5, 0.0, 2.5);

  const alpha = 3.1;  // Phrase laryngeal damping (s^-1)
  const beta  = 20.0; // Accent cricothyroid damping (s^-1)
  const gamma = 0.90; // Accent saturation ceiling

  // Compute cumulative mora start/end times in seconds
  const tStart = new Float64Array(nMoras);
  const tEnd = new Float64Array(nMoras);
  let curSec = 0.0;
  for (let i = 0; i < nMoras; i++) {
    tStart[i] = curSec;
    curSec += moras[i].durMs / 1000.0;
    tEnd[i] = curSec;
  }

  const phraseCommands = [];
  const accentCommands = [];

  // 1. Primary Phrase Command (initiated 80 ms prior to speech onset so mora 1 sits on smooth rising slope)
  const emphBoost = punctType === 'emphatic' ? 1.16 : 1.0;
  const Ap0 = (0.21 + 0.04 * Math.min(1.5, totalDurSec)) * swingScale * emphBoost;
  phraseCommands.push({ t0: -0.080, Ap: Ap0, alpha });

  // 2. Partition long clauses into minor accent phrases (at explicit accent kernels or topic/case particles)
  const subPhrases = [];
  let spStart = 0;
  const PARTICLE_BOUNDARY = new Set(['わ', 'が', 'を', 'も', 'は']);
  for (let i = 0; i < nMoras - 1; i++) {
    const m = moras[i];
    const spanLen = i - spStart + 1;
    const remLen = nMoras - 1 - i;
    if (m.accentAfter && remLen >= 3) {
      subPhrases.push({ s: spStart, e: i, explicitAccent: i });
      spStart = i + 1;
    } else if (
      spanLen >= 2 &&
      remLen >= 3 &&
      PARTICLE_BOUNDARY.has(m.surfaceChar || m.raw) &&
      !moras.slice(spStart, i + 1).some(x => x.accentAfter)
    ) {
      subPhrases.push({ s: spStart, e: i, explicitAccent: -1 });
      spStart = i + 1;
    }
  }
  const lastExplicit = moras.slice(spStart).findIndex(m => m.accentAfter);
  subPhrases.push({
    s: spStart,
    e: nMoras - 1,
    explicitAccent: lastExplicit >= 0 ? spStart + lastExplicit : -1
  });

  // Secondary minor phrase reset if clause has multiple accent phrases and spans > 0.75s
  if (subPhrases.length >= 2 && totalDurSec > 0.72) {
    const secondStart = tStart[subPhrases[1].s];
    phraseCommands.push({ t0: secondStart - 0.055, Ap: 0.10 * swingScale, alpha });
  }

  // 3. Build Accent Commands [T1, T2, Aa] for each accent phrase
  for (let spi = 0; spi < subPhrases.length; spi++) {
    const sp = subPhrases[spi];
    const len = sp.e - sp.s + 1;
    let accIdx = sp.explicitAccent;

    // Default natural accent kernel placement when unspecified:
    // Greetings like おはよう / こんにちわ stay flat/gentle tail (heiban), >=4-mora content phrases drop at e-1
    if (accIdx < 0 && len >= 4 && phraseStyle.tail !== 'flat') {
      const subText = moras.slice(sp.s, sp.e + 1).map(m => m.raw).join('');
      const isHeibanGreeting = /^(おはよう|こんにちわ|こんばんわ|ありがとう)/.test(subText);
      if (!isHeibanGreeting) {
        accIdx = Math.max(sp.s + 1, sp.e - 1);
      }
    }

    // T1: Initial mora lowering -> rise into mora 2 (unless 頭高型 accIdx === sp.s, which starts high before onset!)
    let T1, T2, Aa;
    if (accIdx === sp.s) {
      T1 = tStart[sp.s] - 0.040;
      T2 = tEnd[sp.s] - 0.012;
      Aa = 0.28 * swingScale * emphBoost;
    } else if (accIdx > sp.s) {
      T1 = Math.min(tEnd[sp.s] - 0.018, tStart[sp.s] + 0.065);
      T2 = tEnd[accIdx] - 0.015;
      Aa = 0.25 * swingScale * emphBoost;
    } else {
      // Unaccented (平板型): gentle plateau rise after mora 1 sustained softly toward end of accent phrase
      T1 = len >= 2 ? Math.min(tEnd[sp.s] - 0.015, tStart[sp.s] + 0.070) : tStart[sp.s] - 0.025;
      T2 = tEnd[sp.e] - 0.010;
      Aa = 0.15 * swingScale;
    }

    if (T2 > T1 + 0.015 && Aa > 0.002) {
      accentCommands.push({ T1, T2, Aa, beta, gamma });
    }
  }

  // 4. Phrase-final boundary commands (Question rise ？, Voice CSS `tail: bounce | sigh | flat | crisp`)
  // Kept in `boundaryCommands` so question/tail boundary inflections lift/drop relative to normal phrase pitch
  // rather than shifting the pre-boundary sentence baseline via meanOffset!
  const boundaryCommands = [];
  const lastMoraStart = tStart[nMoras - 1];
  const lastMoraDur = Math.max(0.06, totalDurSec - lastMoraStart);
  if (punctType === 'question') {
    boundaryCommands.push({
      T1: Math.max(0.0, lastMoraStart - 0.015),
      T2: totalDurSec + 0.18,
      Aa: Math.max(0.32, 0.44 * Math.max(0.70, swingScale)),
      beta: 24.0,
      gamma: 0.96
    });
  } else if (phraseStyle.tail === 'bounce' && swingScale > 0.25) {
    boundaryCommands.push({
      T1: Math.max(0.0, totalDurSec - Math.min(0.14, lastMoraDur * 0.92)),
      T2: totalDurSec - 0.018,
      Aa: 0.125 * swingScale,
      beta: 24.0,
      gamma: 0.90
    });
  } else if (phraseStyle.tail === 'sigh' && swingScale > 0.20) {
    boundaryCommands.push({
      T1: Math.max(0.0, totalDurSec - Math.min(0.19, lastMoraDur * 1.25)),
      T2: totalDurSec + 0.15,
      Aa: -0.16 * swingScale,
      beta: 16.0,
      gamma: 0.90
    });
  }

  const evalCoreLnF0 = tSec => {
    let sum = 0.0;
    for (const pc of phraseCommands) {
      sum += pc.Ap * fujisakiGp(tSec - pc.t0, pc.alpha);
    }
    for (const ac of accentCommands) {
      sum += ac.Aa * (fujisakiGa(tSec - ac.T1, ac.beta, ac.gamma) - fujisakiGa(tSec - ac.T2, ac.beta, ac.gamma));
    }
    return sum;
  };

  const evalDeltaLnF0 = tSec => {
    let sum = evalCoreLnF0(tSec);
    for (const bc of boundaryCommands) {
      sum += bc.Aa * (fujisakiGa(tSec - bc.T1, bc.beta, bc.gamma) - fujisakiGa(tSec - bc.T2, bc.beta, bc.gamma));
    }
    return sum;
  };

  let meanOffset = 0.0;
  const nProbe = Math.max(5, Math.min(32, Math.ceil(totalDurSec / 0.025)));
  for (let p = 0; p < nProbe; p++) {
    const tp = ((p + 0.5) / nProbe) * totalDurSec;
    meanOffset += evalCoreLnF0(tp) / nProbe;
  }

  const evalF0Hz = (tMs, basePitchHz) => {
    const tSec = clamp(tMs / 1000.0, 0.0, totalDurSec + 0.05);
    const dLn = evalDeltaLnF0(tSec) - meanOffset;
    return clamp(basePitchHz * Math.exp(dLn), 62.0, 760.0);
  };

  return {
    evalF0Hz,
    phraseCommands,
    accentCommands: accentCommands.concat(boundaryCommands),
    meanOffset,
    totalDurSec
  };
}

/**
 * Apply phonological timing & high-vowel devoicing rules across a breath phrase of moras
 */
function refinePhrasePhonologyAndTiming(moras, punctType) {
  const n = moras.length;
  if (n === 0) return;

  // 1. Intrinsic & Prosodic Mora Duration Adjustment (skipped when user gave an explicit dtMs!)
  const VOWEL_INTRINSIC = { a: 1.05, o: 1.03, e: 1.02, u: 0.95, i: 0.94, N: 1.04 };
  const MANNER_INTRINSIC = {
    vowel: 1.00, stop: 0.99, fric: 1.05, affr: 1.05,
    aspir: 1.00, nasal: 1.02, tap: 0.91, glide: 0.98
  };

  for (let i = 0; i < n; i++) {
    const m = moras[i];
    m.devoiced = null; // null | 'full' | 'light'
    if (m.mod.dtMs !== null || m.isLong) continue;

    if (m.kind === 'cv') {
      const cSpec = CONS_TIMING[m.c] || CONS_TIMING[''];
      let scale = (VOWEL_INTRINSIC[m.v] || 1.0) * (MANNER_INTRINSIC[cSpec.manner] || 1.0);
      if (i === 0) scale *= 1.04; // Word/phrase-initial articulatory anchor
      if (i === n - 1) {
        if (punctType === 'comma') scale *= 1.14;
        else if (punctType === 'period' || punctType === 'question' || punctType === 'emphatic') scale *= 1.20;
        else scale *= 1.08;
      }
      m.durMs = clamp(m.durMs * scale, 28.0, 3000.0);
    } else if (m.kind === 'nasal_mora') {
      const bScale = i === n - 1 ? 1.16 : 1.05;
      m.durMs = clamp(m.durMs * bScale, 30.0, 2000.0);
    } else if (m.kind === 'geminate') {
      m.durMs = clamp(m.durMs * 1.06, 24.0, 1200.0);
    }
  }

  // 2. Tokyo-Standard High-Vowel Devoicing (/i, u/)
  let prevDevoiced = false;
  for (let i = 0; i < n; i++) {
    const m = moras[i];
    if (m.kind !== 'cv' || m.isLong || m.mod.voicingOverride !== null) {
      prevDevoiced = false;
      continue;
    }
    const isHighVowel = m.v === 'i' || m.v === 'u';
    const hasVoicelessOnset = VOICELESS_CONS.has(m.c);
    if (!isHighVowel || !hasVoicelessOnset || prevDevoiced) {
      prevDevoiced = false;
      continue;
    }

    const prev = i > 0 ? moras[i - 1] : null;
    const next = i + 1 < n ? moras[i + 1] : null;

    // Rule A: Copula / polite suffix です・ます at phrase boundary or before か / ね / よ
    if (m.c === 's' && m.v === 'u' && prev && (prev.raw === 'で' || prev.raw === 'ま')) {
      if (!next) {
        m.devoiced = 'full';
        if (m.mod.dtMs === null) m.durMs = clamp(m.durMs * 0.74, 38.0, 220.0);
        if (prev.mod.dtMs === null) prev.durMs = clamp(prev.durMs * 1.10, 45.0, 400.0);
        prevDevoiced = true;
        continue;
      }
      if (next.raw === 'か') {
        m.devoiced = 'full';
        if (m.mod.dtMs === null) m.durMs = clamp(m.durMs * 0.78, 38.0, 220.0);
        prevDevoiced = true;
        continue;
      }
      if (next.raw === 'ね' || next.raw === 'よ') {
        m.devoiced = 'light'; // Crisp shortened whispered /su/ gliding into /ne, yo/
        if (m.mod.dtMs === null) m.durMs = clamp(m.durMs * 0.80, 42.0, 220.0);
        if (prev.mod.dtMs === null) prev.durMs = clamp(prev.durMs * 1.08, 45.0, 400.0);
        prevDevoiced = true;
        continue;
      }
    }

    // Rule B: Inter-voiceless /i, u/ (e.g. した, すき, きく, ひと, つく, ました, でした)
    const nextIsVoiceless = next && (
      (next.kind === 'cv' && VOICELESS_CONS.has(next.c)) ||
      next.kind === 'geminate'
    );
    if (nextIsVoiceless && !m.accentAfter) {
      m.devoiced = 'full';
      if (m.mod.dtMs === null) m.durMs = clamp(m.durMs * 0.80, 36.0, 240.0);
      prevDevoiced = true;
      continue;
    }

    prevDevoiced = false;
  }
}

// Compile one breath phrase of styled moras into Variable-dt Vector Keyframes!
function compilePhraseMorasToKeyframes(moras, phraseStyle, punctType, fujisakiTracesOut = null) {
  const kfs = [];
  if (moras.length === 0) return kfs;

  refinePhrasePhonologyAndTiming(moras, punctType);
  const fujisaki = buildFujisakiPhraseModel(moras, phraseStyle, punctType);
  if (fujisakiTracesOut) {
    fujisakiTracesOut.push({
      phraseText: moras.map(m => m.raw).join(''),
      punctType,
      totalDurSec: +fujisaki.totalDurSec.toFixed(3),
      phraseCommands: fujisaki.phraseCommands,
      accentCommands: fujisaki.accentCommands
    });
  }

  const nMoras = moras.length;
  let elapsedMs = 0.0;

  for (let mi = 0; mi < nMoras; mi++) {
    const m = moras[mi];
    const st = m.style;
    const t0Ms = elapsedMs;
    const t1Ms = elapsedMs + m.durMs;

    const semi0 = m.mod.semiStart ?? 0.0;
    const semi1 = m.mod.semiEnd ?? semi0;

    // Continuous Fujisaki F0 sampler bound to this mora's exact [startMs, endMs] interval!
    const makeSpanF0Evaluator = (spanStartMs, spanEndMs, onsetMicroSemi = 0.0) => {
      return u => {
        const uu = clamp(u, 0.0, 1.0);
        const tMs = spanStartMs + (spanEndMs - spanStartMs) * uu;
        const baseF0 = fujisaki.evalF0Hz(tMs, st.pitchHz);
        const mFrac = m.durMs > 1.0 ? clamp((tMs - t0Ms) / m.durMs, 0.0, 1.0) : uu;
        const userSemi = semi0 + (semi1 - semi0) * mFrac;
        const microCf0 = onsetMicroSemi * Math.exp(-uu * 4.5);
        return clamp(baseF0 * Math.pow(2.0, (userSemi + microCf0) / 12.0), 62.0, 760.0);
      };
    };

    const f0A = clamp(fujisaki.evalF0Hz(t0Ms, st.pitchHz) * Math.pow(2.0, semi0 / 12.0), 62.0, 760.0);
    const f0B = clamp(fujisaki.evalF0Hz(t1Ms, st.pitchHz) * Math.pow(2.0, semi1 / 12.0), 62.0, 760.0);

    const gainDb = st.gainDb + (punctType === 'emphatic' ? 1.4 : 0.0) + m.mod.gainDeltaDb;
    const voicing = m.mod.voicingOverride ?? st.voicing;
    const breath = m.mod.airOverride ?? st.breath;
    const isLastMora = mi === nMoras - 1;
    const prevWasVoiced = mi > 0 && moras[mi - 1].kind !== 'pause' && moras[mi - 1].kind !== 'geminate' && moras[mi - 1].devoiced !== 'full';

    if (m.kind === 'pause') {
      kfs.push({
        dtMs: m.durMs,
        kind: (m.mod.airOverride && m.mod.airOverride > 0.05) ? 'breath_in' : 'silence',
        vowelStart: m.prevVowel || 'a',
        vowelEnd: m.nextVowel || 'a',
        airKey: null,
        f0StartHz: 0,
        f0EndHz: 0,
        gainDb: -40.0 + m.mod.gainDeltaDb,
        voicing: 0.0,
        air: m.mod.airOverride ?? 0.0,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'step',
        sourceLabel: m.mod.airOverride > 0.05 ? '吸気(_)' : '休符(_)'
      });
      elapsedMs += m.durMs;
      continue;
    }

    if (m.kind === 'geminate') {
      kfs.push({
        dtMs: m.durMs,
        kind: 'closure',
        vowelStart: m.prevVowel || 'a',
        vowelEnd: m.nextVowel || m.v || 'a',
        airKey: null,
        f0StartHz: 0,
        f0EndHz: 0,
        gainDb: -90.0,
        voicing: 0.0,
        air: 0.0,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'smooth',
        sourceLabel: 'っ'
      });
      elapsedMs += m.durMs;
      continue;
    }

    if (m.kind === 'nasal_mora') {
      kfs.push({
        dtMs: m.durMs,
        kind: 'vowel',
        vowelStart: 'N',
        vowelEnd: m.nextVowel || 'N',
        airKey: null,
        f0StartHz: f0A,
        f0EndHz: f0B,
        evalF0: makeSpanF0Evaluator(t0Ms, t1Ms, 0.0),
        gainDb: gainDb - 1.6,
        voicing,
        air: breath * 0.55,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: m.mod.vibRateHz ?? 0,
        vibDepthSemi: m.mod.vibDepthSemi ?? 0,
        curve: 'smooth',
        isPhraseTail: isLastMora,
        tailStyle: st.tail,
        sourceLabel: 'ん'
      });
      elapsedMs += m.durMs;
      continue;
    }

    // Standard CV mora (including devoiced high vowels /i̥, u̥/!)
    const cSpec = CONS_TIMING[m.c] || CONS_TIMING[''];
    const timeScale = clamp(m.durMs / Math.max(60.0, st.moraMs), 0.55, 1.35);
    // Intervocalic stops inside continuous speech lenite to shorter, softer closures (anti-chiptune!)
    const intervocalicStopScale = (prevWasVoiced && cSpec.manner === 'stop') ? 0.72 : 1.0;
    const cloMs = Math.min(m.durMs * 0.36, cSpec.cloMs * Math.sqrt(timeScale) * intervocalicStopScale);
    const noiMs = Math.min(m.durMs * 0.44 - cloMs * 0.25, Math.max(0, cSpec.noiMs * (cSpec.manner === 'stop' ? 1.0 : Math.sqrt(timeScale))));
    const vowMs = Math.max(22.0, m.durMs - cloMs - noiMs);

    let subCursorMs = t0Ms;

    // Devoiced mora handling (/i̥, u̥/ in した, です, ます, すき, etc.)
    if (m.devoiced === 'full') {
      if (cloMs >= 2.0) {
        kfs.push({
          dtMs: cloMs,
          kind: 'closure',
          vowelStart: m.prevVowel || m.v,
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: 0,
          f0EndHz: 0,
          gainDb: -92.0,
          voicing: 0.0,
          air: 0.0,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'smooth',
          sourceLabel: `${m.raw}:stop`
        });
      }
      // Whispered cavity-colored consonant + devoiced vowel flow
      const devDur = Math.max(16.0, m.durMs - cloMs);
      kfs.push({
        dtMs: devDur,
        kind: cSpec.manner === 'stop' ? 'burst' : (cSpec.manner === 'aspir' ? 'aspir' : 'fric'),
        vowelStart: cSpec.glide || m.v,
        vowelEnd: m.nextVowel || m.v,
        airKey: cSpec.air || 'h',
        f0StartHz: 0.0,
        f0EndHz: 0.0,
        gainDb: gainDb - 3.0,
        voicing: 0.0,
        air: 0.52,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'easeout',
        isDevoicedMora: true,
        sourceLabel: `${m.raw}(無声化)`
      });
      elapsedMs += m.durMs;
      continue;
    }

    // 1. Optional Consonant Closure Keyframe
    if (cloMs >= 2.0) {
      const cEndMs = subCursorMs + cloMs;
      if (cSpec.manner === 'nasal') {
        kfs.push({
          dtMs: cloMs,
          kind: 'vowel',
          vowelStart: 'N',
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: fujisaki.evalF0Hz(subCursorMs, st.pitchHz),
          f0EndHz: fujisaki.evalF0Hz(cEndMs, st.pitchHz),
          evalF0: makeSpanF0Evaluator(subCursorMs, cEndMs, 0.0),
          gainDb: gainDb - 2.4,
          voicing,
          air: breath * 0.45,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'smooth',
          sourceLabel: `${m.raw}:nasal`
        });
      } else if (cSpec.manner === 'tap') {
        kfs.push({
          dtMs: cloMs,
          kind: 'tap',
          vowelStart: m.prevVowel || m.v,
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: fujisaki.evalF0Hz(subCursorMs, st.pitchHz),
          f0EndHz: fujisaki.evalF0Hz(cEndMs, st.pitchHz),
          evalF0: makeSpanF0Evaluator(subCursorMs, cEndMs, 0.0),
          gainDb: gainDb - 7.5,
          voicing,
          air: breath * 0.45,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'easeout',
          sourceLabel: `${m.raw}:tap`
        });
      } else if (cSpec.voiced) {
        kfs.push({
          dtMs: cloMs,
          kind: 'vowel',
          vowelStart: 'voicebar',
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: fujisaki.evalF0Hz(subCursorMs, st.pitchHz) * 0.985,
          f0EndHz: fujisaki.evalF0Hz(cEndMs, st.pitchHz) * 0.99,
          evalF0: makeSpanF0Evaluator(subCursorMs, cEndMs, -0.15),
          gainDb: gainDb - 7.0,
          voicing,
          air: 0.04,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'smooth',
          sourceLabel: `${m.raw}:vbar`
        });
      } else {
        kfs.push({
          dtMs: cloMs,
          kind: 'closure',
          vowelStart: m.prevVowel || m.v,
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: 0,
          f0EndHz: 0,
          gainDb: -92.0,
          voicing: 0.0,
          air: 0.0,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'smooth',
          sourceLabel: `${m.raw}:stop`
        });
      }
      subCursorMs = cEndMs;
    }

    // 2. Plosive Burst or Fricative/Aspiration Keyframe (intervocalic /h/ becomes soft voiced [ɦ]!)
    if (noiMs >= 2.0) {
      const nEndMs = subCursorMs + noiMs;
      const isBurst = cSpec.manner === 'stop';
      const isAspir = cSpec.manner === 'aspir';
      const isVoicedIntervocalicH = isAspir && prevWasVoiced && voicing > 0.35;
      const cVoicing = isVoicedIntervocalicH ? voicing * 0.52 : (cSpec.voiced ? voicing * 0.76 : 0.0);
      kfs.push({
        dtMs: noiMs,
        kind: isBurst ? 'burst' : (isAspir ? 'aspir' : 'fric'),
        vowelStart: cSpec.glide || m.v,
        vowelEnd: cSpec.glide || m.v,
        airKey: cSpec.air || null,
        f0StartHz: cVoicing > 0.12 ? fujisaki.evalF0Hz(subCursorMs, st.pitchHz) : 0.0,
        f0EndHz: cVoicing > 0.12 ? fujisaki.evalF0Hz(nEndMs, st.pitchHz) : 0.0,
        evalF0: cVoicing > 0.12 ? makeSpanF0Evaluator(subCursorMs, nEndMs, 0.0) : null,
        gainDb: gainDb + (isBurst ? 0.5 : (isVoicedIntervocalicH ? -3.5 : -1.0)),
        voicing: cVoicing,
        air: isBurst ? 0.68 : (isAspir ? (isVoicedIntervocalicH ? 0.44 : 0.55) : 0.64),
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'easeout',
        sourceLabel: `${m.raw}:${isBurst ? 'burst' : 'air'}`
      });
      subCursorMs = nEndMs;
    }

    // 3. Vowel Nucleus Keyframe (gentle +0.16st physiological CF0 decay instead of harsh +0.65st step!)
    const onsetCf0Semi = (!cSpec.voiced && (cSpec.manner === 'stop' || cSpec.manner === 'fric' || cSpec.manner === 'affr'))
      ? 0.16
      : 0.0;
    const effVoicing = m.devoiced === 'light' ? voicing * 0.42 : voicing;
    const effBreath = m.devoiced === 'light' ? Math.max(breath, 0.45) : breath;
    const effGain = m.devoiced === 'light' ? gainDb - 2.8 : gainDb;

    const useVib = vowMs >= 195.0 || m.mod.vibRateHz !== null;
    const vibR = useVib ? (m.mod.vibRateHz ?? st.vibRateHz) : 0.0;
    const vibD = useVib ? (m.mod.vibDepthSemi ?? st.vibDepthSemi) : 0.0;

    if (cSpec.glide && vowMs > 42.0) {
      const gMs = Math.min(36.0, vowMs * 0.38);
      const remMs = vowMs - gMs;
      const gEndMs = subCursorMs + gMs;
      const f0StartGlide = makeSpanF0Evaluator(subCursorMs, gEndMs, onsetCf0Semi)(0.0);
      const f0Mid = makeSpanF0Evaluator(subCursorMs, gEndMs, onsetCf0Semi)(1.0);
      kfs.push({
        dtMs: gMs,
        kind: 'vowel',
        vowelStart: cSpec.glide,
        vowelEnd: m.v,
        airKey: null,
        f0StartHz: f0StartGlide,
        f0EndHz: f0Mid,
        evalF0: makeSpanF0Evaluator(subCursorMs, gEndMs, onsetCf0Semi),
        gainDb: effGain,
        voicing: effVoicing,
        air: effBreath,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'smooth',
        onsetCons: m.c || '',
        codaCons: '',
        postObstruent: cSpec.manner !== 'vowel' && cSpec.manner !== 'glide',
        sourceLabel: `${m.raw}:glide`
      });
      kfs.push({
        dtMs: remMs,
        kind: 'vowel',
        vowelStart: m.v,
        vowelEnd: m.v,
        airKey: null,
        f0StartHz: f0Mid,
        f0EndHz: f0B,
        evalF0: makeSpanF0Evaluator(gEndMs, t1Ms, 0.0),
        gainDb: effGain,
        voicing: effVoicing,
        air: effBreath,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: vibR,
        vibDepthSemi: vibD,
        curve: 'smooth',
        onsetCons: '',
        codaCons: m.nextCons || '',
        postObstruent: false,
        isPhraseTail: isLastMora,
        tailStyle: st.tail,
        sourceLabel: m.raw
      });
    } else {
      const evalSpan = makeSpanF0Evaluator(subCursorMs, t1Ms, onsetCf0Semi);
      kfs.push({
        dtMs: vowMs,
        kind: 'vowel',
        vowelStart: m.v,
        vowelEnd: m.v,
        airKey: null,
        f0StartHz: evalSpan(0.0),
        f0EndHz: f0B,
        evalF0: evalSpan,
        gainDb: effGain,
        voicing: effVoicing,
        air: effBreath,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: vibR,
        vibDepthSemi: vibD,
        curve: 'smooth',
        onsetCons: m.c || '',
        codaCons: m.nextCons || '',
        postObstruent: cSpec.manner !== 'vowel',
        isPhraseTail: isLastMora,
        tailStyle: st.tail,
        sourceLabel: m.devoiced === 'light' ? `${m.raw}(弱声化)` : m.raw
      });
    }

    elapsedMs += m.durMs;
  }

  return kfs;
}

// Parse inline dialogue text (with [.class]{...}, _(ms), Kana(ms, pitch), @kf{...}) into keyframes
function compileDialogueUtterance(rawLine, sheet, voiceId, baseClasses, fujisakiTracesOut = null) {
  const kfs = [];
  let curMoras = [];

  const flushCurPhrase = (punctType, pauseMs, styleForPause) => {
    if (curMoras.length > 0) {
      let lv = 'a';
      for (const m of curMoras) {
        m.prevVowel = lv;
        if (m.v) lv = m.v;
      }
      let nv = 'a';
      let nc = '';
      for (let idx = curMoras.length - 1; idx >= 0; idx--) {
        curMoras[idx].nextVowel = nv;
        curMoras[idx].nextCons = nc;
        if (curMoras[idx].v) nv = curMoras[idx].v;
        if (curMoras[idx].kind === 'cv') nc = curMoras[idx].c || '';
        else if (curMoras[idx].kind === 'nasal_mora') nc = 'n';
        else if (curMoras[idx].kind === 'pause') nc = '';
      }
      kfs.push(...compilePhraseMorasToKeyframes(curMoras, curMoras[curMoras.length - 1].style, punctType, fujisakiTracesOut));
      curMoras = [];
    }
    if (pauseMs > 1.0) {
      kfs.push({
        dtMs: pauseMs,
        kind: 'silence',
        vowelStart: 'a',
        vowelEnd: 'a',
        airKey: null,
        f0StartHz: 0,
        f0EndHz: 0,
        gainDb: -92.0,
        voicing: 0.0,
        air: 0.0,
        tractErb: styleForPause.tractErb,
        silkDb: styleForPause.silkDb,
        shimmer: styleForPause.shimmer,
        hariDb: styleForPause.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'step',
        sourceLabel: '間'
      });
    }
  };

  function walkSpan(text, activeClasses, activeDecls) {
    const spanStyle = resolveCascadedStyle(sheet, voiceId, activeClasses, activeDecls);
    const s = toHiragana(text);
    let i = 0;

    const readOptionalParen = pos => {
      if (s[pos] !== '(') return [null, pos];
      let depth = 0, j = pos;
      while (j < s.length) {
        if (s[j] === '(') depth++;
        else if (s[j] === ')') {
          depth--;
          if (depth === 0) return [s.slice(pos + 1, j), j + 1];
        }
        j++;
      }
      return [s.slice(pos + 1), s.length];
    };

    const readBalancedBraces = pos => {
      if (s[pos] !== '{') return ['', pos];
      let depth = 0, j = pos;
      while (j < s.length) {
        if (s[j] === '{') depth++;
        else if (s[j] === '}') {
          depth--;
          if (depth === 0) return [s.slice(pos + 1, j), j + 1];
        }
        j++;
      }
      return [s.slice(pos + 1), s.length];
    };

    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch) || ch === '「' || ch === '」' || ch === '『' || ch === '』') {
        i++; continue;
      }

      // 1. Explicit @kf { ... } block
      if (s.slice(i, i + 3) === '@kf') {
        let j = i + 3;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '{') {
          flushCurPhrase('plain', 0, spanStyle);
          const [body, nextPos] = readBalancedBraces(j);
          kfs.push(...parseExplicitKfBlock(body, spanStyle));
          i = nextPos;
          continue;
        }
      }

      // 2. Scoped style span [.whisper, pitch=+3st]{ ... }
      if (ch === '[') {
        const closeBracket = s.indexOf(']', i + 1);
        if (closeBracket > i) {
          let j = closeBracket + 1;
          while (j < s.length && /\s/.test(s[j])) j++;
          if (s[j] === '{') {
            const spec = parseBracketSelector(s.slice(i + 1, closeBracket));
            const [inner, nextPos] = readBalancedBraces(j);
            walkSpan(inner, activeClasses.concat(spec.classes), activeDecls.concat(spec.decls));
            i = nextPos;
            continue;
          }
        }
      }

      // 3. Explicit Pause / Breath intake _(180ms) or _(120ms, air=0.5)
      if (ch === '_') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const durMs = clamp((mod.dtMs ?? spanStyle.pauseCommaMs) * mod.dtScale, 10.0, 3000.0);
        curMoras.push({ kind: 'pause', c: '', v: '', raw: '_', durMs, style: spanStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      // 4. Ellipsis … or ... -> natural Tame pause
      if (ch === '…' || s.slice(i, i + 2) === '..') {
        let j = i + 1;
        while (j < s.length && (s[j] === '…' || s[j] === '.')) j++;
        flushCurPhrase('plain', spanStyle.pauseCommaMs * 1.35, spanStyle);
        i = j;
        continue;
      }

      // 5. Accent kernel marker ' or ↓
      if (ch === '\'' || ch === '’' || ch === '↓') {
        if (curMoras.length > 0) curMoras[curMoras.length - 1].accentAfter = true;
        i++; continue;
      }

      // 6. Musical barline '|' & phrase punctuation
      if (ch === '|') {
        flushCurPhrase('plain', 0, spanStyle);
        i++; continue;
      }
      if (ch === '、' || ch === ',') {
        flushCurPhrase('comma', spanStyle.pauseCommaMs, spanStyle);
        i++; continue;
      }
      if (ch === '？' || ch === '?') {
        let j = i + 1;
        while (j < s.length && (s[j] === '！' || s[j] === '!' || s[j] === '？' || s[j] === '?')) j++;
        flushCurPhrase('question', spanStyle.pausePeriodMs * 0.9, spanStyle);
        i = j; continue;
      }
      if (ch === '！' || ch === '!') {
        let j = i + 1;
        let hasQ = false;
        while (j < s.length && (s[j] === '！' || s[j] === '!' || s[j] === '？' || s[j] === '?')) {
          if (s[j] === '？' || s[j] === '?') hasQ = true;
          j++;
        }
        flushCurPhrase(hasQ ? 'question' : 'emphatic', spanStyle.pausePeriodMs * 0.9, spanStyle);
        i = j; continue;
      }
      if (ch === '。') {
        flushCurPhrase('period', spanStyle.pausePeriodMs, spanStyle);
        i++; continue;
      }

      // 7. Long vowel extension ー / 〜 -> coalesce directly into previous mora's vector keyframe!
      if (ch === 'ー' || ch === '〜' || ch === '~') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const addMs = clamp((mod.dtMs ?? spanStyle.moraMs * 0.94) * mod.dtScale, 20.0, 2500.0);
        if (curMoras.length > 0 && curMoras[curMoras.length - 1].kind === 'cv') {
          const prev = curMoras[curMoras.length - 1];
          prev.isLong = true;
          if (mod.dtMs !== null) {
            prev.durMs = clamp(mod.dtMs * mod.dtScale, 25.0, 3000.0);
            prev.mod.dtMs = mod.dtMs;
          } else {
            prev.durMs += addMs;
          }
          prev.raw += 'ー';
          if (mod.semiEnd !== null) prev.mod.semiEnd = mod.semiEnd;
          if (mod.semiStart !== null && prev.mod.semiStart === null) prev.mod.semiStart = mod.semiStart;
          if (mod.vibRateHz !== null) {
            prev.mod.vibRateHz = mod.vibRateHz;
            prev.mod.vibDepthSemi = mod.vibDepthSemi;
          }
          prev.mod.gainDeltaDb += mod.gainDeltaDb;
        } else {
          curMoras.push({ kind: 'cv', c: '', v: 'a', raw: 'あー', isLong: true, durMs: addMs, style: spanStyle, mod, accentAfter: false });
        }
        i = nextPos;
        continue;
      }

      // 8. Digraphs (きゃ, しゃ, ちょ, ふぁ, てぃ...)
      const two = s.slice(i, i + 2);
      if (DIGRAPH_MAP[two]) {
        const [c, v] = DIGRAPH_MAP[two];
        const [pBody, nextPos] = readOptionalParen(i + 2);
        const mod = parseInlineParen(pBody);
        const moraStyle = (mod.classes.length || mod.decls.length)
          ? resolveCascadedStyle(sheet, voiceId, activeClasses.concat(mod.classes), activeDecls.concat(mod.decls))
          : spanStyle;
        const durMs = clamp((mod.dtMs ?? moraStyle.moraMs * 1.05) * mod.dtScale, 25.0, 3000.0);
        curMoras.push({ kind: 'cv', c, v, raw: two, surfaceChar: two, durMs, style: moraStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      // 9. Geminate っ & Moraic Nasal ん
      if (ch === 'っ') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const durMs = clamp((mod.dtMs ?? spanStyle.moraMs * 0.78) * mod.dtScale, 18.0, 1200.0);
        curMoras.push({ kind: 'geminate', c: '', v: '', raw: 'っ', surfaceChar: 'っ', durMs, style: spanStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }
      if (ch === 'ん') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const durMs = clamp((mod.dtMs ?? spanStyle.moraMs * 0.96) * mod.dtScale, 25.0, 2000.0);
        curMoras.push({ kind: 'nasal_mora', c: '', v: 'N', raw: 'ん', surfaceChar: 'ん', durMs, style: spanStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      // 10. Monograph Kana (and natural vowel coalescence: e.g. おう / きょう / えい subtle smoothing!)
      if (MONO_MAP[ch]) {
        const [c, v] = MONO_MAP[ch];
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const moraStyle = (mod.classes.length || mod.decls.length)
          ? resolveCascadedStyle(sheet, voiceId, activeClasses.concat(mod.classes), activeDecls.concat(mod.decls))
          : spanStyle;
        // Standard Tokyo pronunciation: o-column + う -> elongated /o:/ (おはよう -> o-ha-yo:, きょう -> kyo:)
        const prevM = curMoras.length > 0 ? curMoras[curMoras.length - 1] : null;
        const effectiveV = (ch === 'う' && pBody === null && prevM && prevM.kind === 'cv' && prevM.v === 'o')
          ? 'o'
          : v;
        const durMs = clamp((mod.dtMs ?? moraStyle.moraMs) * mod.dtScale, 25.0, 3000.0);
        curMoras.push({ kind: 'cv', c, v: effectiveV, raw: ch, surfaceChar: ch, durMs, style: moraStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      i++;
    }
  }

  const finalSpanStyle = resolveCascadedStyle(sheet, voiceId, baseClasses, []);
  walkSpan(rawLine, baseClasses, []);
  flushCurPhrase('period', finalSpanStyle.pausePeriodMs * 0.65, finalSpanStyle);
  return kfs;
}

/**
 * Top-Level KoeScript Compiler:
 *   Parses inline @voice / .class CSS, @motif macros, |: ... :|*N repeats,
 *   speaker casts (@hikari:), Fujisaki prosody commands, and @kf { ... } blocks -> Variable-dt Vector Keyframes!
 */
export function compileKoeScript(scriptText, externalVoiceCss = '', defaultVoiceId = 'hikari') {
  const cleaned = String(scriptText || '').replace(/\/\*[\s\S]*?\*\//g, '');

  const inlineCssBlocks = [];
  const withoutCss = cleaned.replace(
    /(?:@voice\s+[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+)\s*\{[^}]*\}/g,
    match => {
      inlineCssBlocks.push(match);
      return '';
    }
  );

  const sheet = parseVoiceCss(externalVoiceCss + '\n' + inlineCssBlocks.join('\n'), true);

  const motifs = new Map();
  const dialogueLines = [];
  for (const rawLine of withoutCss.split('\n')) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    const mMotif = line.match(/^@motif\s+([a-zA-Z0-9_-]+)\s*=\s*(.+)$/);
    if (mMotif) {
      motifs.set(mMotif[1].trim(), mMotif[2].trim());
    } else {
      dialogueLines.push(line);
    }
  }

  const statements = [];
  let buf = '';
  let braceDepth = 0;
  for (const line of dialogueLines) {
    for (const ch of line) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
    buf = buf ? (buf + '\n' + line) : line;
    if (braceDepth === 0) {
      statements.push(buf);
      buf = '';
    }
  }
  if (buf.trim()) statements.push(buf);

  const keyframes = [];
  const fujisakiPhrases = [];
  keyframes.push({
    dtMs: 35.0,
    kind: 'silence',
    vowelStart: 'a',
    vowelEnd: 'a',
    airKey: null,
    f0StartHz: 0,
    f0EndHz: 0,
    gainDb: -92.0,
    voicing: 0.0,
    air: 0.0,
    tractErb: 0.6,
    silkDb: 3.0,
    shimmer: 0.03,
    hariDb: 8.5,
    vibRateHz: 0,
    vibDepthSemi: 0,
    curve: 'step',
    sourceLabel: 'lead'
  });

  let currentVoice = defaultVoiceId;
  let currentClasses = [];

  for (const stmt of statements) {
    let body = stmt.trim();
    const castM = body.match(/^(?:@([a-zA-Z0-9_.-]+)\s*:|\[([a-zA-Z0-9_.-]+)\](?!\s*\{))\s*([\s\S]*)$/);
    if (castM) {
      const tag = (castM[1] || castM[2]).trim();
      const parts = tag.split('.').filter(Boolean);
      if (parts.length > 0) {
        if (sheet.voices.has(parts[0])) {
          currentVoice = parts[0];
          currentClasses = parts.slice(1);
        } else {
          currentClasses = parts;
        }
      }
      body = castM[3].trim();
    }
    if (!body) continue;

    const expanded = expandMotifsAndRepeats(body, motifs, 0);
    const lineKfs = compileDialogueUtterance(expanded, sheet, currentVoice, currentClasses, fujisakiPhrases);
    keyframes.push(...lineKfs);
  }

  const totalDurationMs = keyframes.reduce((a, k) => a + k.dtMs, 0);
  const devoicedCount = keyframes.filter(k => k.isDevoicedMora || /\(無声化|弱声化\)/.test(k.sourceLabel || '')).length;
  return {
    keyframes,
    fujisakiPhrases,
    devoicedCount,
    motifsCount: motifs.size,
    voicesAvailable: Array.from(sheet.voices.keys()),
    classesAvailable: Array.from(sheet.classes.keys()),
    totalDurationMs
  };
}
