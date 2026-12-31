//! `tts_labo_glassbox_v060` — Zero-Dependency Pure-Rust (`std` only) Full Glass-Box DSP Core (`Carbon`)
//!
//! Designed for seamless integration with Researcher Astra's `Solo 02` and `Nice_boat_period`
//! (`mini_bunshinkyoku` / 文心局 autonomous broadcast harness):
//!   - Hardened `MAX_MORAE = 512` input safety cap (matching `Nice_boat_period` `kuda` fuse).
//!   - Dictionary-Boundary Lexical Markers (`⟪単語⟫` vs `単語でないもの`): wraps Kanji dictionary words,
//!     Katakana loanwords, numbers, Kana content stems, and Function-Name / Code-Identifier English
//!     (`get_user_id`, `encodeWav16Bit`, `fetchData`, `parseJSON`, `Mac`, `PC`, `ASR`) in `⟪...⟫`
//!     before flattening to kana, protecting particle `は->わ` / `へ->え` outside words and reallocating
//!     fast-speech vowel duration from compressed particles to content words (`0.0 ms` tempo inflation).
//!   - Complete 6-Class Consonant Physics ("子音の完全攻略"):
//!     unvoiced stops (`/p,t,k/` silent hold + burst + Stevens/Blumstein `/k,g/` velar pinch),
//!     voiced stops (`/b,d,g/` voice bar + release), affricates (`/ts,ch,j/` stop onset + steep sibilant jet),
//!     place-shaped `fric_bw` (`560/780/920/1250 Hz`), `/r/` tap dip, raised-cosine silent occlusion gate on
//!     geminate `っ` (`CLOSURE`, `> 24 dB` valley at `2.0x`), and `>= 68..72 ms` comma pause separation.
//!   - Engine A: `ARIS` 22-Pole / 2-Gated-Nasal-Zero Fant LF physical decoder.
//!   - Engine B & C: 44-Section *Convolutional VocalTrax* exact parity-cancelled transfer
//!     `H(w) = H_h(w/2)/4` frozen-block FFT convolution + Cámara (2026) sublingual biphonic 2nd source.
//!   - Post-FX: QMUL × Sony AI `DiffVox` McAdams 2-axis perceptual timbre space (`Brightness` × `Spaciousness`)
//!     with `>330 Hz` Wind-Guard high-pass and tempo-coupled reverb ducking.
//!   - `No Gate, No Spool` Dual Falsifier CI: `measure_haruko_sobriety_and_gap`.

use std::f64::consts::PI;

pub const MAX_MORAE: usize = 512;
pub const LEX_OPEN: char = '⟪';
pub const LEX_CLOSE: char = '⟫';
pub const PUA_LEX_OPEN: char = '\u{E010}';
pub const PUA_LEX_CLOSE: char = '\u{E011}';

#[inline]
pub fn is_lex_open(ch: char) -> bool {
    ch == LEX_OPEN || ch == PUA_LEX_OPEN
}

#[inline]
pub fn is_lex_close(ch: char) -> bool {
    ch == LEX_CLOSE || ch == PUA_LEX_CLOSE
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EngineKind {
    Aris22P2Z,
    VocalTrax44,
    Biphonic44,
}

#[derive(Clone, Copy, Debug)]
pub struct CastPreset {
    pub name: &'static str,
    pub base_f0_hz: f64,
    pub mora_sec: f64,
    pub rd_offset: f64,
    pub formant_scale: f64,
    pub brightness: f64,
    pub spaciousness: f64,
}

impl CastPreset {
    pub fn by_name(name: &str) -> Self {
        match name.trim().to_ascii_lowercase().as_str() {
            // 📿 イタコ / Mac役 丸三つぬくみ (ツッコミ・豪語ボケ — live `742b359` 244-246 Hz / spread 1.00)
            "maru3" | "mac" | "haruko" => Self {
                name: "maru3",
                base_f0_hz: 246.0,
                mora_sec: 0.116,
                rd_offset: -0.02,
                formant_scale: 1.00,
                brightness: 0.18,
                spaciousness: 0.10,
            },
            // 🏯 神社 / PC役 ロボアンカ (データ派256K相方 — live `742b359` 162 Hz / spread 0.92-0.93)
            "robo" | "pc" => Self {
                name: "robo",
                base_f0_hz: 162.0,
                mora_sec: 0.112,
                rd_offset: -0.08,
                formant_scale: 0.92,
                brightness: 0.16,
                spaciousness: 0.08,
            },
            // 📡 放送局 MC 着替えぬくみ
            _ => Self {
                name: "nukumi",
                base_f0_hz: 238.0,
                mora_sec: 0.124,
                rd_offset: 0.06,
                formant_scale: 0.98,
                brightness: 0.14,
                spaciousness: 0.15,
            },
        }
    }

    /// Returns a tempo-adjusted preset (`tempo = 1.0` normal, `1.32` live fast, `1.85..2.00` Ultra-Hayakuchi).
    pub fn with_tempo(mut self, tempo: f64) -> Self {
        let t = clamp(tempo, 0.55, 2.20);
        self.mora_sec = clamp(self.mora_sec / t, 0.048, 0.240);
        self
    }
}

#[derive(Clone, Debug)]
pub struct PhaseGesture {
    pub label: String,
    pub kind: &'static str,
    pub c_kind: &'static str,
    pub in_lexical_word: bool,
    pub is_word_start: bool,
    pub phase_start: f64,
    pub phase_end: f64,
    pub f0_hz: f64,
    pub voiced: f64,
    pub rd: f64,
    pub f1: f64,
    pub f2: f64,
    pub f3: f64,
    pub b1: f64,
    pub b2: f64,
    pub b3: f64,
    pub nasal_gate: f64,
    pub nz1: f64,
    pub nz2: f64,
    pub gain: f64,
    pub fric_hz: f64,
    pub fric_bw: f64,
    pub fric_gain: f64,
    pub c_weight: f64,
    pub turn_strength: f64,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct ControlFrame {
    pub f0: f64,
    pub voiced: f64,
    pub rd: f64,
    pub f1: f64,
    pub f2: f64,
    pub f3: f64,
    pub b1: f64,
    pub b2: f64,
    pub b3: f64,
    pub nasal_gate: f64,
    pub nz1: f64,
    pub nz2: f64,
    pub gain: f64,
    pub noise_gain: f64,
    pub fric_hz: f64,
    pub fric_bw: f64,
    pub fric_gain: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AuditVerdict {
    PassSoberClean,
    FailDrunkSlur,
    FailGapBreathLeak,
}

impl AuditVerdict {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::PassSoberClean => "PASS_SOBER_CLEAN",
            Self::FailDrunkSlur => "FAIL_DRUNK_SLUR",
            Self::FailGapBreathLeak => "FAIL_GAP_BREATH_LEAK",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct AuditReport {
    pub verdict: AuditVerdict,
    pub boom_minus_core_db: f64,
    pub gap_low_below_2k_db: f64,
    pub gap_mid_2k_4k_db: f64,
    pub gap_high_4k_8k_db: f64,
}

#[inline]
fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo { lo } else if x > hi { hi } else { x }
}

pub fn fft_radix2(re: &mut [f64], im: &mut [f64], inverse: bool) {
    let n = re.len();
    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while (j & bit) != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2usize;
    while len <= n {
        let ang = if inverse { 2.0 * PI } else { -2.0 * PI } / (len as f64);
        let (wlen_re, wlen_im) = (ang.cos(), ang.sin());
        let half = len >> 1;
        let mut i = 0usize;
        while i < n {
            let (mut w_re, mut w_im) = (1.0, 0.0);
            for k in 0..half {
                let (u_re, u_im) = (re[i + k], im[i + k]);
                let v_re = re[i + k + half] * w_re - im[i + k + half] * w_im;
                let v_im = re[i + k + half] * w_im + im[i + k + half] * w_re;
                re[i + k] = u_re + v_re;
                im[i + k] = u_im + v_im;
                re[i + k + half] = u_re - v_re;
                im[i + k + half] = u_im - v_im;
                let nw_re = w_re * wlen_re - w_im * wlen_im;
                w_im = w_re * wlen_im + w_im * wlen_re;
                w_re = nw_re;
            }
            i += len;
        }
        len <<= 1;
    }
    if inverse {
        let inv = 1.0 / (n as f64);
        for i in 0..n {
            re[i] *= inv;
            im[i] *= inv;
        }
    }
}

// ============================================================================
// 0. Lexical Word Boundary Markers (`⟪単語⟫`) & Function-Name English G2P
// ============================================================================

const KANJI_WORD_DICT: &[(&str, &str)] = &[
    ("東京特許許可局", "とうきょうとっきょきょかきょく"),
    ("超早口", "ちょうはやくち"),
    ("早口言葉", "はやくちことば"),
    ("音声認識", "おんせいにんしき"),
    ("関数名", "かんすうめい"),
    ("単語辞書", "たんごじしょ"),
    ("小さな", "ちいさな"),
    ("生卵", "なまたまご"),
    ("待って", "まって"),
    ("怒る", "おこる"),
    ("計算", "けいさん"),
    ("記録", "きろく"),
    ("確認", "かくにん"),
    ("生麦", "なまむぎ"),
    ("生米", "なまごめ"),
    ("切符", "きっぷ"),
    ("発表", "はっぴょう"),
    ("出席", "しゅっせき"),
    ("東京", "とうきょう"),
    ("特許", "とっきょ"),
    ("許可", "きょか"),
    ("早口", "はやくち"),
    ("子音", "しいん"),
    ("母音", "ぼいん"),
    ("促音", "そくおん"),
    ("単語", "たんご"),
    ("辞書", "じしょ"),
    ("目印", "めじるし"),
    ("関数", "かんすう"),
    ("英語", "えいご"),
    ("対応", "たいおう"),
    ("共有", "きょうゆう"),
    ("両立", "りょうりつ"),
    ("完全", "かんぜん"),
    ("攻略", "こうりゃく"),
    ("配信", "はいしん"),
    ("漫才", "まんざい"),
    ("呼ぶ", "よぶ"),
    ("食う", "くう"),
    ("隣", "となり"),
    ("客", "きゃく"),
    ("柿", "かき"),
    ("事", "こと"),
    ("局", "きょく"),
];

const KANA_CONTENT_STEMS: &[&str] = &[
    "ちょっと", "こつこつ", "さっき", "しかし", "ちいさな", "よく",
];

/// Splits `snake_case`, `camelCase`, `PascalCase`, `SCREAMING_SNAKE`, acronyms (`parseJSON`, `getHTTPUrl`),
/// and digits (`encodeWav16Bit` -> `["encode", "Wav", "16", "Bit"]`).
pub fn split_code_identifier(ident: &str) -> Vec<String> {
    let mut out = Vec::new();
    for part in ident.split('_') {
        if part.is_empty() {
            continue;
        }
        let chars: Vec<char> = part.chars().collect();
        let mut start = 0usize;
        for i in 1..chars.len() {
            let prev = chars[i - 1];
            let curr = chars[i];
            let next = chars.get(i + 1).copied();
            let digit_boundary = prev.is_ascii_digit() != curr.is_ascii_digit();
            let camel_boundary = prev.is_ascii_lowercase() && curr.is_ascii_uppercase();
            let acronym_boundary = prev.is_ascii_uppercase()
                && curr.is_ascii_uppercase()
                && next.map(|n| n.is_ascii_lowercase()).unwrap_or(false);
            if digit_boundary || camel_boundary || acronym_boundary {
                out.push(chars[start..i].iter().collect());
                start = i;
            }
        }
        if start < chars.len() {
            out.push(chars[start..].iter().collect());
        }
    }
    out
}

fn english_letter_kana(ch: char) -> &'static str {
    match ch.to_ascii_lowercase() {
        'a' => "えー", 'b' => "びー", 'c' => "しー", 'd' => "でぃー", 'e' => "いー",
        'f' => "えふ", 'g' => "じー", 'h' => "えいち", 'i' => "あい", 'j' => "じぇー",
        'k' => "けー", 'l' => "える", 'm' => "えむ", 'n' => "えぬ", 'o' => "おー",
        'p' => "ぴー", 'q' => "きゅー", 'r' => "あーる", 's' => "えす", 't' => "てぃー",
        'u' => "ゆー", 'v' => "ぶい", 'w' => "だぶりゅー", 'x' => "えっくす", 'y' => "わい",
        'z' => "ずぃー", _ => "",
    }
}

fn digits_to_kana(num_str: &str) -> String {
    match num_str {
        "8" => "えいと".into(),
        "16" => "しっくすてぃーん".into(),
        "24" => "とぅえんてぃーふぉー".into(),
        "32" => "さーてぃーとぅー".into(),
        "44" => "ふぉーてぃーふぉー".into(),
        "48" => "ふぉーてぃーえいと".into(),
        "64" => "しっくすてぃーふぉー".into(),
        _ => {
            let mut s = String::new();
            for c in num_str.chars() {
                s.push_str(match c {
                    '0' => "ぜろ", '1' => "いち", '2' => "に", '3' => "さん", '4' => "よん",
                    '5' => "ご", '6' => "ろく", '7' => "なな", '8' => "はち", '9' => "きゅう",
                    _ => "",
                });
            }
            s
        }
    }
}

/// Converts a split code identifier sub-token (`get`, `user`, `id`, `encode`, `Wav`, `16`, `Bit`, `JSON`, `ASR`)
/// into Japanese phonetic kana suitable for high-intelligibility fast speech.
pub fn english_token_to_kana(tok: &str) -> String {
    if tok.is_empty() {
        return String::new();
    }
    if tok.chars().all(|c| c.is_ascii_digit()) {
        return digits_to_kana(tok);
    }
    let lower = tok.to_ascii_lowercase();
    let is_all_upper = tok.len() >= 2 && tok.chars().all(|c| c.is_ascii_uppercase());
    if is_all_upper {
        match tok {
            "JSON" => return "じぇいそん".into(),
            "WAV" => return "わぶ".into(),
            "MAC" => return "まっく".into(),
            "RAM" => return "らむ".into(),
            "ROM" => return "ろむ".into(),
            "REST" => return "れすと".into(),
            "SIMD" => return "しむでぃー".into(),
            _ => {
                let mut sp = String::new();
                for c in tok.chars() {
                    sp.push_str(english_letter_kana(c));
                }
                return sp;
            }
        }
    }

    if let Some(hit) = match lower.as_str() {
        "mac" => Some("まっく"),
        "pc" => Some("ぴーしー"),
        "id" => Some("あいでぃー"),
        "api" => Some("えーぴーあい"),
        "url" => Some("ゆーあーるえる"),
        "asr" => Some("えーえすあーる"),
        "tts" => Some("てぃーてぃーえす"),
        "cpu" => Some("しーぴーゆー"),
        "gpu" => Some("じーぴーゆー"),
        "get" => Some("げっと"),
        "set" => Some("せっと"),
        "put" => Some("ぷっと"),
        "let" => Some("れっと"),
        "user" => Some("ゆーざー"),
        "users" => Some("ゆーざーず"),
        "fetch" => Some("ふぇっち"),
        "data" => Some("でーた"),
        "encode" => Some("えんこーど"),
        "decode" => Some("でこーど"),
        "wav" | "wave" => Some("わぶ"),
        "bit" => Some("びっと"),
        "bits" => Some("びっつ"),
        "byte" => Some("ばいと"),
        "parse" => Some("ぱーす"),
        "json" => Some("じぇいそん"),
        "init" => Some("いにっと"),
        "load" => Some("ろーど"),
        "save" => Some("せーぶ"),
        "read" => Some("りーど"),
        "write" => Some("らいと"),
        "run" => Some("らん"),
        "call" => Some("こーる"),
        "sync" => Some("しんく"),
        "async" => Some("えいしんく"),
        "calc" => Some("かるく"),
        "compute" => Some("こんぴゅーと"),
        "fast" => Some("ふぁすと"),
        "voice" => Some("ぼいす"),
        "audio" => Some("おーでぃお"),
        "frame" => Some("ふれーむ"),
        "token" => Some("とーくん"),
        "error" | "err" => Some("えらー"),
        "check" => Some("ちぇっく"),
        "test" => Some("てすと"),
        "bench" => Some("べんち"),
        "carbon" => Some("かーぼん"),
        "rust" => Some("らすと"),
        "node" => Some("のーど"),
        _ => None,
    } {
        return hit.into();
    }

    if tok.len() == 1 {
        if let Some(c) = tok.chars().next() {
            return english_letter_kana(c).into();
        }
    }

    // Compact rule-based English G2P fallback
    let bytes = lower.as_bytes();
    let mut out = String::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let rem = &lower[i..];
        if rem.starts_with("tion") {
            out.push_str("しょん");
            i += 4;
            continue;
        }
        if rem.starts_with("ch") {
            out.push_str("ち");
            i += 2;
            continue;
        }
        if rem.starts_with("sh") {
            out.push_str("し");
            i += 2;
            continue;
        }
        if rem.starts_with("th") {
            out.push_str("す");
            i += 2;
            continue;
        }
        if rem.starts_with("ee") || rem.starts_with("ea") {
            out.push_str("いー");
            i += 2;
            continue;
        }
        if rem.starts_with("oo") {
            out.push_str("うー");
            i += 2;
            continue;
        }
        let c = bytes[i] as char;
        let next_v = bytes.get(i + 1).copied().map(|b| b as char);
        if "aiueo".contains(c) {
            out.push(match c {
                'a' => 'あ', 'i' => 'い', 'u' => 'う', 'e' => 'え', _ => 'お',
            });
            i += 1;
            continue;
        }
        if let Some(v) = next_v.filter(|x| "aiueo".contains(*x)) {
            let cv = match (c, v) {
                ('k' | 'c' | 'q', 'a') => "か", ('k' | 'c' | 'q', 'i') => "き", ('k' | 'c' | 'q', 'u') => "く", ('k' | 'c' | 'q', 'e') => "け", ('k' | 'c' | 'q', _) => "こ",
                ('g', 'a') => "が", ('g', 'i') => "ぎ", ('g', 'u') => "ぐ", ('g', 'e') => "げ", ('g', _) => "ご",
                ('s', 'a') => "さ", ('s', 'i') => "し", ('s', 'u') => "す", ('s', 'e') => "せ", ('s', _) => "そ",
                ('z', 'a') => "ざ", ('z', 'i') => "じ", ('z', 'u') => "ず", ('z', 'e') => "ぜ", ('z', _) => "ぞ",
                ('t', 'a') => "た", ('t', 'i') => "てぃ", ('t', 'u') => "とぅ", ('t', 'e') => "て", ('t', _) => "と",
                ('d', 'a') => "だ", ('d', 'i') => "でぃ", ('d', 'u') => "どぅ", ('d', 'e') => "で", ('d', _) => "ど",
                ('n', 'a') => "な", ('n', 'i') => "に", ('n', 'u') => "ぬ", ('n', 'e') => "ね", ('n', _) => "の",
                ('h', 'a') => "は", ('h', 'i') => "ひ", ('h', 'u') => "ふ", ('h', 'e') => "へ", ('h', _) => "ほ",
                ('f', 'a') => "ふぁ", ('f', 'i') => "ふぃ", ('f', 'u') => "ふ", ('f', 'e') => "ふぇ", ('f', _) => "ふぉ",
                ('b' | 'v', 'a') => "ば", ('b' | 'v', 'i') => "び", ('b' | 'v', 'u') => "ぶ", ('b' | 'v', 'e') => "べ", ('b' | 'v', _) => "ぼ",
                ('p', 'a') => "ぱ", ('p', 'i') => "ぴ", ('p', 'u') => "ぷ", ('p', 'e') => "ぺ", ('p', _) => "ぽ",
                ('m', 'a') => "ま", ('m', 'i') => "み", ('m', 'u') => "む", ('m', 'e') => "め", ('m', _) => "も",
                ('r' | 'l', 'a') => "ら", ('r' | 'l', 'i') => "り", ('r' | 'l', 'u') => "る", ('r' | 'l', 'e') => "れ", ('r' | 'l', _) => "ろ",
                ('w', 'a') => "わ", ('w', 'i') => "うぃ", ('w', 'e') => "うぇ", ('w', _) => "うぉ",
                ('y', 'a') => "や", ('y', 'u') => "ゆ", ('y', _) => "よ",
                ('j', 'a') => "じゃ", ('j', 'i') => "じ", ('j', 'u') => "じゅ", ('j', 'e') => "じぇ", ('j', _) => "じょ",
                _ => "あ",
            };
            out.push_str(cv);
            i += 2;
            continue;
        }
        out.push_str(match c {
            'n' | 'm' => "ん",
            'k' | 'c' | 'q' => "く",
            'g' => "ぐ",
            's' => "す",
            'z' => "ず",
            't' => "と",
            'd' => "ど",
            'p' => "ぷ",
            'b' | 'v' => "ぶ",
            'f' => "ふ",
            'r' | 'l' => "る",
            _ => "",
        });
        i += 1;
    }
    out
}

/// Annotates dictionary-resolved content words, Katakana words, Kana stems, numbers, and ASCII
/// function/code identifiers with `⟪...⟫` (`LEX_OPEN`/`LEX_CLOSE`) while rewriting grammatical
/// particles `は->わ` and `へ->え` ONLY outside `⟪...⟫`.
pub fn annotate_lexical_words(raw: &str) -> String {
    let chars: Vec<char> = raw.chars().collect();
    let mut out = String::with_capacity(raw.len() + 32);
    let mut i = 0usize;
    let mut in_explicit_lex = false;

    while i < chars.len() {
        let ch = chars[i];
        if is_lex_open(ch) {
            in_explicit_lex = true;
            out.push(LEX_OPEN);
            i += 1;
            continue;
        }
        if is_lex_close(ch) {
            in_explicit_lex = false;
            out.push(LEX_CLOSE);
            i += 1;
            continue;
        }
        if in_explicit_lex {
            out.push(ch);
            i += 1;
            continue;
        }

        let rem: String = chars[i..].iter().collect();

        // 1. Longest-first Kanji dictionary word match -> `⟪reading⟫`
        let mut matched_dict = false;
        for &(surface, reading) in KANJI_WORD_DICT {
            if rem.starts_with(surface) {
                out.push(LEX_OPEN);
                out.push_str(reading);
                out.push(LEX_CLOSE);
                i += surface.chars().count();
                matched_dict = true;
                break;
            }
        }
        if matched_dict {
            continue;
        }

        // 2. Katakana loanword run -> `⟪...⟫`
        if ('\u{30A1}'..='\u{30FA}').contains(&ch) {
            let mut j = i + 1;
            while j < chars.len() && (('\u{30A1}'..='\u{30FA}').contains(&chars[j]) || chars[j] == 'ー') {
                j += 1;
            }
            out.push(LEX_OPEN);
            for &kc in &chars[i..j] {
                out.push(kc);
            }
            out.push(LEX_CLOSE);
            i = j;
            continue;
        }

        // 3. ASCII Code Identifier / Function Name / Number -> split & wrap each lexical subword in `⟪...⟫`
        if ch.is_ascii_alphanumeric() || ch == '_' {
            let mut j = i + 1;
            while j < chars.len() && (chars[j].is_ascii_alphanumeric() || chars[j] == '_') {
                j += 1;
            }
            let ident: String = chars[i..j].iter().collect();
            for sub in split_code_identifier(&ident) {
                let kana = english_token_to_kana(&sub);
                if !kana.is_empty() {
                    out.push(LEX_OPEN);
                    out.push_str(&kana);
                    out.push(LEX_CLOSE);
                }
            }
            i = j;
            continue;
        }

        // 4. Kana lexical content stem -> `⟪...⟫`
        let mut matched_stem = false;
        for &stem in KANA_CONTENT_STEMS {
            if rem.starts_with(stem) {
                out.push(LEX_OPEN);
                out.push_str(stem);
                out.push(LEX_CLOSE);
                i += stem.chars().count();
                matched_stem = true;
                break;
            }
        }
        if matched_stem {
            continue;
        }

        // 5. Unmarked grammatical particle (`単語でないもの`): `は -> わ`, `へ -> え` after a boundary/word
        let prev = if i > 0 { Some(chars[i - 1]) } else { None };
        let next = chars.get(i + 1).copied();
        let after_word = out.ends_with(LEX_CLOSE)
            || prev.map(|p| ('\u{4E00}'..='\u{9FFF}').contains(&p) || ('\u{3041}'..='\u{3096}').contains(&p)).unwrap_or(false);
        let before_break_or_clause = next
            .map(|n| "、。！？!? \t\n".contains(n) || ('\u{4E00}'..='\u{9FFF}').contains(&n) || ('\u{3041}'..='\u{30FA}').contains(&n))
            .unwrap_or(true);

        if ch == 'は' && after_word && before_break_or_clause {
            out.push('わ');
        } else if ch == 'へ' && after_word && before_break_or_clause {
            out.push('え');
        } else {
            out.push(ch);
        }
        i += 1;
    }

    out
}

// ============================================================================
// 1. Convolutional VocalTrax 44-Section Exact Waveguide Engine
// ============================================================================

pub fn areas_to_reflections(areas: &[f64]) -> Vec<f64> {
    let mut r = Vec::with_capacity(areas.len().saturating_sub(1));
    for i in 0..areas.len().saturating_sub(1) {
        let a0 = areas[i].max(1e-6);
        let a1 = areas[i + 1].max(1e-6);
        r.push((a0 - a1) / (a0 + a1));
    }
    r
}

pub fn run_recurrent_vocaltrax(source: &[f64], areas: &[f64], d: f64, rg: f64, rl: f64) -> Vec<f64> {
    let s = areas.len();
    let r = areas_to_reflections(areas);
    let (mut right, mut left) = (vec![0.0; s], vec![0.0; s]);
    let (mut nr, mut nl) = (vec![0.0; s], vec![0.0; s]);
    let mut out = vec![0.0; source.len()];
    for (n, &u_in) in source.iter().enumerate() {
        let mut lip_sum = 0.0;
        for h in 0..2 {
            lip_sum += right[s - 1];
            let u_half = if h == 0 { u_in } else { 0.0 };
            nr[0] = d * (u_half + rg * left[0]);
            for i in 0..(s - 1) {
                let w = r[i] * (right[i] + left[i + 1]);
                nr[i + 1] = d * (right[i] - w);
                nl[i] = d * (left[i + 1] + w);
            }
            nl[s - 1] = d * rl * right[s - 1];
            right.copy_from_slice(&nr);
            left.copy_from_slice(&nl);
        }
        out[n] = 0.25 * lip_sum;
    }
    out
}

pub fn eval_waveguide_transfer_exact(areas: &[f64], n_fft: usize, d: f64, rg: f64, rl: f64) -> Vec<f64> {
    let s = areas.len();
    let r = areas_to_reflections(areas);
    let mut h_re = vec![0.0; n_fft];
    let mut h_im = vec![0.0; n_fft];
    let half = n_fft >> 1;

    for k in 0..=half {
        let w_half = (PI * (k as f64)) / (n_fft as f64); // omega / 2 for even S!
        let (a_re, a_im) = (d * (-w_half).cos(), d * (-w_half).sin());
        let (mut q_re, mut q_im) = (a_re * rl, a_im * rl);
        let (mut p_re, mut p_im) = (1.0, 0.0);

        for i in (0..(s - 1)).rev() {
            let ri = r[i];
            let aq_re = a_re * q_re - a_im * q_im;
            let aq_im = a_re * q_im + a_im * q_re;
            let den_re = 1.0 + ri * aq_re;
            let den_im = ri * aq_im;
            let inv_den = 1.0 / (den_re * den_re + den_im * den_im).max(1e-30);

            let num_re = ri + aq_re;
            let fq_re = (num_re * den_re + aq_im * den_im) * inv_den;
            let fq_im = (aq_im * den_re - num_re * den_im) * inv_den;
            q_re = a_re * fq_re - a_im * fq_im;
            q_im = a_re * fq_im + a_im * fq_re;

            let sc = 1.0 - ri;
            let id_re = sc * den_re * inv_den;
            let id_im = -sc * den_im * inv_den;
            let t_re = a_re * id_re - a_im * id_im;
            let t_im = a_re * id_im + a_im * id_re;
            let np_re = p_re * t_re - p_im * t_im;
            p_im = p_re * t_im + p_im * t_re;
            p_re = np_re;
        }
        let aq0_re = a_re * q_re - a_im * q_im;
        let aq0_im = a_re * q_im + a_im * q_re;
        let gd_re = 1.0 - rg * aq0_re;
        let gd_im = -rg * aq0_im;
        let inv_g = 1.0 / (gd_re * gd_re + gd_im * gd_im).max(1e-30);
        let g_re = (a_re * gd_re + a_im * gd_im) * inv_g;
        let g_im = (a_im * gd_re - a_re * gd_im) * inv_g;

        h_re[k] = 0.25 * (g_re * p_re - g_im * p_im);
        h_im[k] = 0.25 * (g_re * p_im + g_im * p_re);
        if k > 0 && k < half {
            h_re[n_fft - k] = h_re[k];
            h_im[n_fft - k] = -h_im[k];
        }
    }
    fft_radix2(&mut h_re, &mut h_im, true);
    h_re
}

pub fn formants_to_44_cell_areas(f1: f64, f2: f64, f3: f64, nasal_gate: f64) -> [f64; 44] {
    let c1 = -1.65 * clamp((f1 - 540.0) / 540.0, -0.65, 0.70);
    let c2 = -1.55 * clamp((f2 - 1620.0) / 1620.0, -0.65, 0.75);
    let c3 = -1.25 * clamp((f3 - 2820.0) / 2820.0, -0.45, 0.55);
    let mut areas = [1.0; 44];
    for i in 0..44 {
        let x = ((i as f64) + 0.5) / 44.0;
        let mut log_a = (2.2 + 0.55 * (PI * x).sin()).ln()
            + c1 * (PI * x).cos()
            + c2 * (3.0 * PI * x).cos()
            + c3 * (5.0 * PI * x).cos();
        if nasal_gate > 0.05 {
            let vd = (x - 0.54) / 0.14;
            let pd = (x - 0.25) / 0.15;
            log_a += -0.85 * nasal_gate * (-0.5 * vd * vd).exp()
                + 0.45 * nasal_gate * (-0.5 * pd * pd).exp();
        }
        areas[i] = clamp(log_a.exp(), 0.18, 11.5);
    }
    areas
}

// ============================================================================
// 2. LF Glottal Pulse & ARIS 22-Pole / 2-Gated-Nasal-Zero Decoder
// ============================================================================

pub fn eval_lf_pulse(rd_in: f64, phase01: f64) -> f64 {
    let rd = clamp(rd_in, 0.3, 2.7);
    let ra = clamp((-1.0 + 4.8 * rd) / 100.0, 0.008, 0.16);
    let rk = clamp((22.4 + 11.8 * rd) / 100.0, 0.24, 0.60);
    let denom = 4.0 * ((0.11 * rd) / (0.5 + 1.2 * rk) - ra);
    let rg = clamp(rk / denom.max(0.08), 0.68, 1.70);
    let tp = 1.0 / (2.0 * rg);
    let te = clamp(tp * (1.0 + rk), 0.36, 0.88);
    let ta = clamp(ra, 0.008, 0.92 * (1.0 - te));
    let d = 1.0 - te;
    let wg = PI / tp;
    let eps = 1.0 / ta;
    if phase01 <= te {
        -(1.8 * (phase01 - te)).exp() * ((wg * phase01).sin() / (wg * te).sin().max(0.08))
    } else {
        -(1.0 / (eps * ta * 3.2)) * ((-eps * (phase01 - te)).exp() - (-eps * d).exp())
    }
}

const RES_POLES: [(f64, f64); 8] = [
    (3350.0, 260.0), (3980.0, 310.0), (4720.0, 360.0), (5520.0, 420.0),
    (6380.0, 490.0), (7280.0, 560.0), (8250.0, 650.0), (9350.0, 760.0),
];

pub fn synth_aris_22p_2z(frames: &[ControlFrame], sr: usize, hop: usize) -> Vec<f64> {
    let n_total = frames.len() * hop;
    let sr_f = sr as f64;
    let mut out = vec![0.0; n_total];
    let (mut py1, mut py2) = ([0.0; 11], [0.0; 11]);
    let (mut zx1, mut zx2) = ([0.0; 2], [0.0; 2]);
    let mut phase = 0.0;
    let mut rng: u32 = 0x2026_CAFE;

    for n in 0..n_total {
        let f_pos = ((n as f64) / (hop as f64)).min((frames.len() - 1) as f64);
        let i0 = f_pos.floor() as usize;
        let i1 = (i0 + 1).min(frames.len() - 1);
        let u = f_pos - (i0 as f64);
        let (a, b) = (&frames[i0], &frames[i1]);
        let lerp = |x: f64, y: f64| x + (y - x) * u;

        let f0 = lerp(a.f0, b.f0);
        let voiced = lerp(a.voiced, b.voiced);
        let rd = lerp(a.rd, b.rd);
        let nasal_gate = clamp(lerp(a.nasal_gate, b.nasal_gate), 0.0, 1.0);

        let mut eh = 0.0;
        if f0 > 40.0 && voiced > 1e-3 {
            phase += f0 / sr_f;
            if phase >= 1.0 {
                phase -= phase.floor();
            }
            eh = eval_lf_pulse(rd, phase) * voiced;
        }
        rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
        let noise = -1.0 + 2.0 * ((rng as f64) / 4294967296.0);
        let mut sig = eh + noise * lerp(a.noise_gain, b.noise_gain);

        if nasal_gate > 1e-4 {
            let zf = [lerp(a.nz1, b.nz1), lerp(a.nz2, b.nz2)];
            let zb = [190.0, 280.0];
            for m in 0..2 {
                if zf[m] >= 0.46 * sr_f {
                    continue;
                }
                let rz = ((-PI * zb[m]) / sr_f).exp().min(0.985) * nasal_gate;
                let b1 = -2.0 * rz * ((2.0 * PI * zf[m]) / sr_f).cos();
                let b2 = rz * rz;
                let y = (sig + b1 * zx1[m] + b2 * zx2[m]) / (1.0 + b1.abs() + b2).max(0.35);
                zx2[m] = zx1[m];
                zx1[m] = sig;
                sig = y;
            }
        } else {
            zx1 = [sig, sig];
            zx2 = [sig, sig];
        }

        let mut fl = [0.0; 11];
        let mut bl = [0.0; 11];
        fl[0] = lerp(a.f1, b.f1); bl[0] = lerp(a.b1, b.b1);
        fl[1] = lerp(a.f2, b.f2); bl[1] = lerp(a.b2, b.b2);
        fl[2] = lerp(a.f3, b.f3); bl[2] = lerp(a.b3, b.b3);
        for j in 0..8 {
            fl[3 + j] = RES_POLES[j].0;
            bl[3 + j] = RES_POLES[j].1;
        }
        for p in 0..11 {
            if fl[p] >= 0.475 * sr_f {
                continue;
            }
            let ri = ((-PI * bl[p]) / sr_f).exp().min(0.99);
            let a1 = 2.0 * ri * ((2.0 * PI * fl[p]) / sr_f).cos();
            let a2 = -ri * ri;
            let dc = (1.0 - a1 - a2).max(0.05);
            let y = dc * sig + a1 * py1[p] + a2 * py2[p];
            py2[p] = py1[p];
            py1[p] = y;
            sig = y;
        }
        out[n] = sig * lerp(a.gain, b.gain);
    }
    out
}

// ============================================================================
// 3. DiffVox McAdams 2-Axis FX & Dual Anti-Goodhart Falsifier
// ============================================================================

pub fn apply_diffvox_mcadams_fx(samples: &mut [f64], sr: usize, brightness: f64, spaciousness: f64) {
    let sr_f = sr as f64;
    let br = clamp(brightness, -1.0, 1.0);
    let sp = clamp(spaciousness, 0.0, 1.0);

    if br.abs() >= 1e-3 {
        let a1_amp = 10.0_f64.powf((-2.8 * br) / 40.0);
        let w1 = (2.0 * PI * 310.0) / sr_f;
        let al1 = w1.sin() / 2.1;
        let c1 = w1.cos();
        let a01 = 1.0 + al1 / a1_amp;
        run_biquad(samples, (1.0 + al1 * a1_amp) / a01, (-2.0 * c1) / a01, (1.0 - al1 * a1_amp) / a01, (-2.0 * c1) / a01, (1.0 - al1 / a1_amp) / a01);

        let a2_amp = 10.0_f64.powf((5.5 * br) / 40.0);
        let w2 = (2.0 * PI * 3100.0) / sr_f;
        let (c2, s2) = (w2.cos(), w2.sin());
        let al2 = 0.5 * s2 * ((a2_amp + 1.0 / a2_amp) * (1.0 / 0.82 - 1.0) + 2.0).sqrt();
        let sq = 2.0 * a2_amp.sqrt() * al2;
        let a02 = (a2_amp + 1.0) - (a2_amp - 1.0) * c2 + sq;
        run_biquad(
            samples,
            (a2_amp * ((a2_amp + 1.0) + (a2_amp - 1.0) * c2 + sq)) / a02,
            (-2.0 * a2_amp * ((a2_amp - 1.0) + (a2_amp + 1.0) * c2)) / a02,
            (a2_amp * ((a2_amp + 1.0) + (a2_amp - 1.0) * c2 - sq)) / a02,
            (2.0 * ((a2_amp - 1.0) - (a2_amp + 1.0) * c2)) / a02,
            ((a2_amp + 1.0) - (a2_amp - 1.0) * c2 - sq) / a02,
        );
    }

    if sp >= 1e-3 {
        let n_len = samples.len();
        let mut send = vec![0.0; n_len];
        let mut wet = vec![0.0; n_len];
        let hp_a = ((-2.0 * PI * 330.0) / sr_f).exp();
        let (mut hx, mut hy) = (0.0, 0.0);
        for i in 0..n_len {
            let y = hp_a * (hy + samples[i] - hx);
            hx = samples[i];
            hy = y;
            send[i] = y;
        }
        let fb = 0.56 + 0.28 * sp;
        for ms in [29.7, 37.1, 41.1, 43.7] {
            let dl = ((ms * 0.001 * sr_f).round() as usize).max(8);
            let mut line = vec![0.0; dl];
            let (mut ptr, mut lp) = (0usize, 0.0);
            for i in 0..n_len {
                let d = line[ptr];
                lp = d * 0.66 + lp * 0.34;
                line[ptr] = send[i] + lp * fb;
                ptr = if ptr + 1 >= dl { 0 } else { ptr + 1 };
                wet[i] += 0.25 * d;
            }
        }
        for ms in [5.0, 1.7] {
            let dl = ((ms * 0.001 * sr_f).round() as usize).max(4);
            let mut line = vec![0.0; dl];
            let mut ptr = 0usize;
            for i in 0..n_len {
                let x = wet[i];
                let bo = line[ptr];
                let v = x + 0.5 * bo;
                line[ptr] = v;
                ptr = if ptr + 1 >= dl { 0 } else { ptr + 1 };
                wet[i] = bo - 0.5 * v;
            }
        }
        let pre = (0.014 * sr_f).round() as usize;
        let (wm, dm) = (0.36 * sp, 1.0 - 0.14 * sp);
        for i in 0..n_len {
            let w = if i >= pre { wet[i - pre] } else { 0.0 };
            samples[i] = dm * samples[i] + wm * w;
        }
    }
    let mut pk = 1e-6_f64;
    for &x in samples.iter() {
        pk = pk.max(x.abs());
    }
    if pk > 0.94 {
        let sc = 0.92 / pk;
        for x in samples.iter_mut() {
            *x *= sc;
        }
    }
}

fn run_biquad(buf: &mut [f64], b0: f64, b1: f64, b2: f64, a1: f64, a2: f64) {
    let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
    for x in buf.iter_mut() {
        let x0 = *x;
        let y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x0;
        y2 = y1; y1 = y0;
        *x = y0;
    }
}

#[derive(Clone, Copy, Debug)]
pub struct VowelRef {
    pub f0: f64,
    pub rd: f64,
    pub f1: f64,
    pub f2: f64,
    pub f3: f64,
    pub b1: f64,
    pub b2: f64,
    pub b3: f64,
}

pub fn measure_haruko_sobriety_and_gap(samples: &[f64], sr: usize, f0_hz: f64, center_sec: f64, is_biphonic: bool) -> AuditReport {
    measure_haruko_sobriety_and_gap_ref(samples, sr, f0_hz, center_sec, is_biphonic, None)
}

fn boom_ratio_db_win(samples: &[f64], sr: usize, center_sec: f64, win_sec: f64) -> f64 {
    let sr_f = sr as f64;
    let c_samp = (center_sec * sr_f).round() as isize;
    let win = ((sr_f * clamp(win_sec, 0.032, 0.080)) as usize).min(samples.len());
    let st = ((c_samp - (win as isize) / 2).max(0) as usize).min(samples.len().saturating_sub(win));
    let goertzel = |lo: f64, hi: f64| -> f64 {
        let mut sum = 0.0;
        let mut cnt = 0usize;
        let n = win;
        if n < 32 { return 0.0; }
        let mut f = lo;
        while f <= hi {
            let coeff = 2.0 * ((2.0 * PI * f) / sr_f).cos();
            let (mut s1, mut s2) = (0.0, 0.0);
            for i in 0..n {
                let h = 0.5 - 0.5 * ((2.0 * PI * (i as f64)) / ((n - 1) as f64)).cos();
                let s0 = samples[st + i] * h + coeff * s1 - s2;
                s2 = s1; s1 = s0;
            }
            sum += ((s1 * s1 + s2 * s2 - coeff * s1 * s2) / ((n * n) as f64)).max(0.0);
            cnt += 1;
            f += 45.0;
        }
        if cnt > 0 { sum / (cnt as f64) } else { 0.0 }
    };
    10.0 * ((goertzel(150.0, 450.0) + 1e-18) / (goertzel(500.0, 2600.0) + 1e-18)).log10()
}

fn reference_boom_db_win(v: &VowelRef, sr: usize, win_sec: f64) -> f64 {
    let hop = 120usize;
    let fr = ControlFrame {
        f0: v.f0, voiced: 1.0, rd: v.rd, f1: v.f1, f2: v.f2, f3: v.f3, b1: v.b1, b2: v.b2, b3: v.b3,
        nasal_gate: 0.0, nz1: 950.0, nz2: 1980.0, gain: 1.0, noise_gain: 0.0025, fric_hz: 0.0, fric_bw: 650.0, fric_gain: 0.0,
    };
    let frames = vec![fr; 100];
    let pcm = synth_aris_22p_2z(&frames, sr, hop);
    boom_ratio_db_win(&pcm, sr, 0.25, win_sec)
}

pub fn measure_haruko_sobriety_and_gap_ref(samples: &[f64], sr: usize, f0_hz: f64, center_sec: f64, is_biphonic: bool, vowel: Option<VowelRef>) -> AuditReport {
    measure_haruko_sobriety_and_gap_ref_dur(samples, sr, f0_hz, center_sec, is_biphonic, vowel, 0.10)
}

pub fn measure_haruko_sobriety_and_gap_ref_dur(
    samples: &[f64],
    sr: usize,
    f0_hz: f64,
    center_sec: f64,
    is_biphonic: bool,
    vowel: Option<VowelRef>,
    vowel_dur_sec: f64,
) -> AuditReport {
    let sr_f = sr as f64;
    let c_samp = (center_sec * sr_f).round() as isize;
    let per_sec = 1.0 / f0_hz.max(50.0);
    let n_cycles: usize = if vowel_dur_sec >= 0.075 && 8.0 * per_sec <= 0.80 * vowel_dur_sec {
        8
    } else if 6.0 * per_sec <= 0.88 * vowel_dur_sec {
        6
    } else {
        4
    };
    let samples_per_cycle = 1024.0 / (n_cycles as f64);
    let harm_span: isize = if n_cycles >= 6 { 1 } else { 0 };
    let gap_span: isize = if n_cycles >= 8 { 1 } else { 0 };
    let gap_norm: f64 = 1.0;
    let per = sr_f * per_sec;
    let (mut re, mut im) = (vec![0.0; 1024], vec![0.0; 1024]);
    for i in 0..1024 {
        let pos = (c_samp as f64) + (((i as f64) - 512.0) / samples_per_cycle) * per;
        let i0 = pos.floor() as isize;
        let val = if i0 >= 0 && (i0 + 1) < (samples.len() as isize) {
            let f = pos - (i0 as f64);
            samples[i0 as usize] * (1.0 - f) + samples[(i0 + 1) as usize] * f
        } else {
            0.0
        };
        let hann = 0.5 - 0.5 * ((2.0 * PI * (i as f64)) / 1023.0).cos();
        re[i] = val * hann;
    }
    fft_radix2(&mut re, &mut im, false);

    let calc_band = |lo: f64, hi: f64| -> f64 {
        let max_k = ((0.45 * sr_f) / f0_hz).floor() as usize;
        let (mut hp, mut gp, mut cnt) = (0.0, 0.0, 0usize);
        for k in 1..=max_k.min(60) {
            let f = (k as f64) * f0_hz;
            if f < lo || f > hi { continue; }
            let bh = (n_cycles * k) as isize;
            let bg = bh - ((n_cycles / 2) as isize);
            if bh + harm_span >= 512 || bg - gap_span < 2 { continue; }
            for d in -harm_span..=harm_span {
                let ih = (bh + d) as usize;
                hp += re[ih] * re[ih] + im[ih] * im[ih];
            }
            for d in -gap_span..=gap_span {
                let ig = (bg + d) as usize;
                gp += (re[ig] * re[ig] + im[ig] * im[ig]) * gap_norm;
            }
            cnt += 1;
        }
        if cnt > 0 { 10.0 * ((gp + 1e-18) / (hp + 1e-18)).log10() } else { 0.0 }
    };

    let low_db = calc_band(120.0, 2000.0);
    let mid_db = calc_band(2000.0, 4000.0);
    let high_db = calc_band(4000.0, (0.45 * sr_f).min(8000.0));

    let win_sec = clamp(vowel_dur_sec * 0.72, 0.032, 0.080);
    let raw_boom_db = boom_ratio_db_win(samples, sr, center_sec, win_sec);
    let boom_db = match vowel {
        Some(v) => raw_boom_db - reference_boom_db_win(&v, sr, win_sec),
        None => raw_boom_db,
    };

    let core_limit = if is_biphonic { -8.0 } else { -16.5 };
    let verdict = if boom_db > 6.8 {
        AuditVerdict::FailDrunkSlur
    } else if low_db > core_limit {
        AuditVerdict::FailGapBreathLeak
    } else {
        AuditVerdict::PassSoberClean
    };

    AuditReport {
        verdict,
        boom_minus_core_db: boom_db,
        gap_low_below_2k_db: low_db,
        gap_mid_2k_4k_db: mid_db,
        gap_high_4k_8k_db: high_db,
    }
}

// ============================================================================
// 4. Lexical Marker + Kana/English -> 6-Class Consonant Phase .koe -> Multi-Engine Speech
// ============================================================================

fn map_kana_char(ch: char) -> Option<(&'static str, char)> {
    let c = if ('\u{30A1}'..='\u{30F6}').contains(&ch) {
        char::from_u32((ch as u32) - 0x60).unwrap_or(ch)
    } else {
        ch
    };
    Some(match c {
        'あ' => ("", 'a'),  'い' => ("", 'i'),  'う' => ("", 'u'),  'え' => ("", 'e'),  'お' => ("", 'o'),
        'か' => ("k", 'a'), 'き' => ("k", 'i'), 'く' => ("k", 'u'), 'け' => ("k", 'e'), 'こ' => ("k", 'o'),
        'が' => ("g", 'a'), 'ぎ' => ("g", 'i'), 'ぐ' => ("g", 'u'), 'げ' => ("g", 'e'), 'ご' => ("g", 'o'),
        'さ' => ("s", 'a'), 'し' => ("sh",'i'), 'す' => ("s", 'u'), 'せ' => ("s", 'e'), 'そ' => ("s", 'o'),
        'ざ' => ("z", 'a'), 'じ' => ("j", 'i'), 'ず' => ("z", 'u'), 'ぜ' => ("z", 'e'), 'ぞ' => ("z", 'o'),
        'た' => ("t", 'a'), 'ち' => ("ch",'i'), 'つ' => ("ts",'u'), 'て' => ("t", 'e'), 'と' => ("t", 'o'),
        'だ' => ("d", 'a'), 'ぢ' => ("j", 'i'), 'づ' => ("z", 'u'), 'で' => ("d", 'e'), 'ど' => ("d", 'o'),
        'な' => ("n", 'a'), 'に' => ("n", 'i'), 'ぬ' => ("n", 'u'), 'ね' => ("n", 'e'), 'の' => ("n", 'o'),
        'は' => ("h", 'a'), 'ひ' => ("hy",'i'), 'ふ' => ("f", 'u'), 'へ' => ("h", 'e'), 'ほ' => ("h", 'o'),
        'ば' => ("b", 'a'), 'び' => ("b", 'i'), 'ぶ' => ("b", 'u'), 'べ' => ("b", 'e'), 'ぼ' => ("b", 'o'),
        'ぱ' => ("p", 'a'), 'ぴ' => ("p", 'i'), 'ぷ' => ("p", 'u'), 'ぺ' => ("p", 'e'), 'ぽ' => ("p", 'o'),
        'ま' => ("m", 'a'), 'み' => ("m", 'i'), 'む' => ("m", 'u'), 'め' => ("m", 'e'), 'も' => ("m", 'o'),
        'や' => ("y", 'a'), 'ゆ' => ("y", 'u'), 'よ' => ("y", 'o'),
        'ら' => ("r", 'a'), 'り' => ("r", 'i'), 'る' => ("r", 'u'), 'れ' => ("r", 'e'), 'ろ' => ("r", 'o'),
        'わ' => ("w", 'a'), 'を' => ("", 'o'),  'ゔ' => ("v", 'u'),
        _ => return None,
    })
}

fn vowel_targets(v: char, scale: f64) -> (f64, f64, f64, f64, f64, f64, f64) {
    let (f1, f2, f3, b1, b2, b3, rd) = match v {
        'i' => (310.0, 2560.0, 3320.0, 95.0, 155.0, 210.0, 0.84),
        'u' => (350.0, 1420.0, 2760.0, 105.0, 160.0, 220.0, 0.90),
        'e' => (510.0, 2140.0, 2980.0, 115.0, 160.0, 220.0, 0.86),
        'o' => (490.0, 960.0, 2820.0, 115.0, 150.0, 215.0, 0.90),
        _   => (760.0, 1340.0, 2920.0, 130.0, 165.0, 220.0, 0.88),
    };
    (f1 * scale, f2 * scale, (f3 * scale).min(3245.0), b1, b2, b3, rd)
}

fn cons_place(c: &str) -> &'static str {
    match c {
        "p" | "py" | "b" | "by" | "m" | "my" | "f" | "v" | "w" => "labial",
        "t" | "d" | "s" | "z" | "ts" | "n" | "r" => "alveolar",
        "sh" | "ch" | "j" | "hy" | "ky" | "gy" | "ny" | "ry" | "y" => "palatal",
        "k" | "g" => "velar",
        _ => "glottal",
    }
}

fn ahead_hermite(yp: f64, y0: f64, y1: f64, yn: f64, u: f64) -> f64 {
    let d0 = y1 - y0;
    if d0.abs() < 1e-12 { return y0; }
    let mut m0 = 0.5 * ((y0 - yp) + d0);
    let mut m1 = 0.5 * (d0 + (yn - y1));
    m0 = if m0 * d0 <= 0.0 { 0.0 } else { clamp(m0, -2.6 * d0.abs(), 2.6 * d0.abs()) };
    m1 = if m1 * d0 <= 0.0 { 0.0 } else { clamp(m1, -2.6 * d0.abs(), 2.6 * d0.abs()) };
    let u2 = u * u;
    let u3 = u2 * u;
    (2.0 * u3 - 3.0 * u2 + 1.0) * y0 + (u3 - 2.0 * u2 + u) * m0 + (-2.0 * u3 + 3.0 * u2) * y1 + (u3 - u2) * m1
}

/// Fast-speech normalized ratio in [0, 1]: 0 at >= 108 ms/mora, 1 at <= 62 ms/mora.
#[inline]
pub fn compute_fast_speech_ratio(mora_sec: f64) -> f64 {
    clamp((0.108 - mora_sec) / 0.046, 0.0, 1.0)
}

/// Ultra-Hayakuchi (`超早口`) normalized ratio in [0, 1]: 0 at >= 67 ms/mora, 1 at <= 50 ms/mora.
#[inline]
pub fn compute_ultra_speech_ratio(mora_sec: f64) -> f64 {
    clamp((0.067 - mora_sec) / 0.017, 0.0, 1.0)
}

/// Monotone C1 Target-Plateau warp preventing vowel formant undershoot during rapid-fire manzai speech.
#[inline]
pub fn warp_fast_plateau(u: f64, fast_ratio: f64, left_vowel: bool, right_vowel: bool) -> f64 {
    warp_fast_plateau_ultra(u, fast_ratio, left_vowel, right_vowel, 0.0)
}

#[inline]
pub fn warp_fast_plateau_ultra(u: f64, fast_ratio: f64, left_hold: bool, right_hold: bool, ultra_ratio: f64) -> f64 {
    if fast_ratio <= 1e-6 {
        return u;
    }
    let u_rat = clamp(ultra_ratio, 0.0, 1.0);
    let hold_w = (0.34 + 0.08 * u_rat) * fast_ratio;
    let edge_w = (0.08 + 0.04 * u_rat) * fast_ratio;
    let p0 = if left_hold { hold_w } else { edge_w };
    let p1 = if right_hold { hold_w } else { edge_w };
    if u <= p0 {
        return 0.0;
    }
    if u >= 1.0 - p1 {
        return 1.0;
    }
    let v = clamp((u - p0) / (1.0 - p0 - p1).max(1e-5), 0.0, 1.0);
    v * v * (3.0 - 2.0 * v)
}

#[inline]
fn consonant_floor_sec(c_kind: &str, c_weight: f64, ultra_ratio: f64) -> f64 {
    if c_kind == "affr_vl" || (c_kind == "fric_vl" && c_weight >= 0.43) {
        0.034 - 0.006 * ultra_ratio
    } else if c_kind == "stop_vl" || c_kind == "fric_vl" || c_kind == "fric_vd" || c_kind == "affr_vd" {
        0.026 - 0.005 * ultra_ratio
    } else if c_kind == "tap" {
        0.018 - 0.004 * ultra_ratio
    } else {
        0.022 - 0.005 * ultra_ratio
    }
}

/// 6-Class Physical Consonant Micro-Envelope (`stop_vl`, `stop_vd`, `affr_vl`, `affr_vd`, `tap`, `fric`).
fn eval_consonant_micro_envelope(c_kind: &str, cs: f64, ce: f64, t: f64) -> f64 {
    let dur = (ce - cs).max(1e-4);
    let (lead, trail) = (0.0020, 0.0020);
    if t < cs - lead || t > ce + trail {
        return 0.0;
    }
    let u_c = clamp((t - cs) / dur, 0.0, 1.0);
    match c_kind {
        "stop_vl" => {
            if t < cs + 0.30 * dur || t > ce + trail {
                return 0.0;
            }
            let b_start = cs + 0.30 * dur;
            let b_span = ((ce + trail) - b_start).max(1e-4);
            let u_b = clamp((t - b_start) / b_span, 0.0, 1.0);
            let atk = if u_b < 0.22 { 0.5 - 0.5 * ((PI * u_b) / 0.22).cos() } else { 1.0 };
            let dec = if u_b > 0.36 { 0.5 + 0.5 * ((PI * (u_b - 0.36)) / 0.64).cos() } else { 1.0 };
            1.12 * atk * dec
        }
        "stop_vd" => {
            if u_c < 0.48 { 0.0 } else { 1.10 * (PI * clamp((u_c - 0.48) / 0.52, 0.0, 1.0)).sin() }
        }
        "affr_vl" | "affr_vd" => {
            if t < cs + 0.25 * dur || t > ce + trail {
                return 0.0;
            }
            let f_start = cs + 0.25 * dur;
            let f_span = ((ce + trail) - f_start).max(1e-4);
            let u_f = clamp((t - f_start) / f_span, 0.0, 1.0);
            let atk = if u_f < 0.20 { 0.5 - 0.5 * ((PI * u_f) / 0.20).cos() } else { 1.0 };
            let rel = if u_f > 0.72 { 0.5 + 0.5 * ((PI * (u_f - 0.72)) / 0.28).cos() } else { 1.0 };
            1.08 * atk * rel
        }
        "tap" => {
            if u_c >= 0.45 { (PI * ((u_c - 0.45) / 0.55)).sin() } else { 0.0 }
        }
        _ => {
            let edge = (0.28 * dur).min(0.006);
            if t < cs + edge {
                let u_in = clamp((t - (cs - lead)) / (edge + lead), 0.0, 1.0);
                0.5 - 0.5 * (PI * u_in).cos()
            } else if t > ce - edge {
                let u_out = clamp(((ce + trail) - t) / (edge + trail), 0.0, 1.0);
                0.5 - 0.5 * (PI * u_out).cos()
            } else {
                1.0
            }
        }
    }
}

pub fn speak_japanese_kana_with_tempo(text: &str, engine: EngineKind, preset: CastPreset, tempo: f64) -> (Vec<f64>, usize, AuditReport) {
    speak_japanese_kana(text, engine, preset.with_tempo(tempo))
}

pub fn speak_japanese_kana(text: &str, engine: EngineKind, preset: CastPreset) -> (Vec<f64>, usize, AuditReport) {
    let sr = 24000usize;
    let frame_sec = 0.005;
    let hop = 120usize;
    let fast_ratio = compute_fast_speech_ratio(preset.mora_sec);
    let ultra_ratio = compute_ultra_speech_ratio(preset.mora_sec);
    let sibilant_scale = 0.5 + 0.5 * preset.formant_scale;
    let bw_focus = 1.0 - 0.14 * fast_ratio - 0.06 * ultra_ratio;
    let fast_rd_trim = -0.05 * fast_ratio - 0.03 * ultra_ratio;
    let fast_burst_lift = 1.0 + 0.18 * fast_ratio + 0.08 * ultra_ratio;

    let marked = annotate_lexical_words(text);
    let chars: Vec<char> = marked.chars().collect();
    // (label, kind, c_code, v_ch, in_lex, is_word_start)
    let mut morae: Vec<(String, &'static str, &'static str, char, bool, bool)> = Vec::new();
    let mut last_v = 'a';
    let mut in_lex = false;
    let mut next_word_start = false;

    let mut idx_c = 0usize;
    while idx_c < chars.len() {
        if morae.len() >= MAX_MORAE {
            break; // Hardened 512-mora safety fuse!
        }
        let raw_ch = chars[idx_c];
        if is_lex_open(raw_ch) {
            in_lex = true;
            next_word_start = true;
            idx_c += 1;
            continue;
        }
        if is_lex_close(raw_ch) {
            in_lex = false;
            next_word_start = false;
            idx_c += 1;
            continue;
        }
        let ch = if ('\u{30A1}'..='\u{30F6}').contains(&raw_ch) {
            char::from_u32((raw_ch as u32) - 0x60).unwrap_or(raw_ch)
        } else {
            raw_ch
        };
        let next_hira = chars.get(idx_c + 1).copied().map(|rc| {
            if ('\u{30A1}'..='\u{30F6}').contains(&rc) {
                char::from_u32((rc as u32) - 0x60).unwrap_or(rc)
            } else {
                rc
            }
        });

        if ch == ' ' {
            next_word_start = true;
            idx_c += 1;
            continue;
        }
        if ch == 'ん' {
            morae.push(("ん".into(), "N", "N", 'a', in_lex, in_lex && next_word_start));
            next_word_start = false;
            idx_c += 1;
            continue;
        }
        if ch == 'っ' {
            morae.push(("っ".into(), "Q", "", last_v, in_lex, in_lex && next_word_start));
            next_word_start = false;
            idx_c += 1;
            continue;
        }
        if ch == 'ー' {
            morae.push(("ー".into(), "LONG", "", last_v, in_lex, false));
            idx_c += 1;
            continue;
        }
        if "、，,".contains(ch) {
            if !morae.last().map(|m| m.1 == "PS" || m.1 == "PF").unwrap_or(false) {
                morae.push(("、".into(), "PS", "", last_v, false, false));
            }
            idx_c += 1;
            continue;
        }
        if "。．.！？!?".contains(ch) {
            morae.push((ch.to_string(), "PF", if "？?".contains(ch) { "Q?" } else { "" }, last_v, false, false));
            idx_c += 1;
            continue;
        }

        // Check palatalized / loanword digraphs (`きゃ`, `しゃ`, `ちゃ`, `てぃ`, `ふぁ`, etc.)
        if let Some(nh) = next_hira {
            let dig = match (ch, nh) {
                ('き', 'ゃ') => Some(("きゃ", "ky", 'a')), ('き', 'ゅ') => Some(("きゅ", "ky", 'u')), ('き', 'ょ') => Some(("きょ", "ky", 'o')),
                ('ぎ', 'ゃ') => Some(("ぎゃ", "gy", 'a')), ('ぎ', 'ゅ') => Some(("ぎゅ", "gy", 'u')), ('ぎ', 'ょ') => Some(("ぎょ", "gy", 'o')),
                ('し', 'ゃ') => Some(("しゃ", "sh", 'a')), ('し', 'ゅ') => Some(("しゅ", "sh", 'u')), ('し', 'ょ') => Some(("しょ", "sh", 'o')),
                ('じ', 'ゃ') => Some(("じゃ", "j",  'a')), ('じ', 'ゅ') => Some(("じゅ", "j",  'u')), ('じ', 'ょ') => Some(("じょ", "j",  'o')),
                ('ち', 'ゃ') => Some(("ちゃ", "ch", 'a')), ('ち', 'ゅ') => Some(("ちゅ", "ch", 'u')), ('ち', 'ょ') => Some(("ちょ", "ch", 'o')),
                ('に', 'ゃ') => Some(("にゃ", "ny", 'a')), ('に', 'ゅ') => Some(("にゅ", "ny", 'u')), ('に', 'ょ') => Some(("にょ", "ny", 'o')),
                ('ひ', 'ゃ') => Some(("ひゃ", "hy", 'a')), ('ひ', 'ゅ') => Some(("ひゅ", "hy", 'u')), ('ひ', 'ょ') => Some(("ひょ", "hy", 'o')),
                ('び', 'ゃ') => Some(("びゃ", "by", 'a')), ('び', 'ゅ') => Some(("びゅ", "by", 'u')), ('び', 'ょ') => Some(("びょ", "by", 'o')),
                ('ぴ', 'ゃ') => Some(("ぴゃ", "py", 'a')), ('ぴ', 'ゅ') => Some(("ぴゅ", "py", 'u')), ('ぴ', 'ょ') => Some(("ぴょ", "py", 'o')),
                ('み', 'ゃ') => Some(("みゃ", "my", 'a')), ('み', 'ゅ') => Some(("みゅ", "my", 'u')), ('み', 'ょ') => Some(("みょ", "my", 'o')),
                ('り', 'ゃ') => Some(("りゃ", "ry", 'a')), ('り', 'ゅ') => Some(("りゅ", "ry", 'u')), ('り', 'ょ') => Some(("りょ", "ry", 'o')),
                ('ふ', 'ぁ') => Some(("ふぁ", "f",  'a')), ('ふ', 'ぃ') => Some(("ふぃ", "f",  'i')), ('ふ', 'ぇ') => Some(("ふぇ", "f",  'e')), ('ふ', 'ぉ') => Some(("ふぉ", "f",  'o')),
                ('て', 'ぃ') => Some(("てぃ", "t",  'i')), ('で', 'ぃ') => Some(("でぃ", "d",  'i')),
                ('と', 'ぅ') => Some(("とぅ", "t",  'u')), ('ど', 'ぅ') => Some(("どぅ", "d",  'u')),
                ('う', 'ぃ') => Some(("うぃ", "w",  'i')), ('う', 'ぇ') => Some(("うぇ", "w",  'e')), ('う', 'ぉ') => Some(("うぉ", "w",  'o')),
                _ => None,
            };
            if let Some((lbl, cc, vv)) = dig {
                morae.push((lbl.into(), "CV", cc, vv, in_lex, in_lex && next_word_start));
                next_word_start = false;
                last_v = vv;
                idx_c += 2;
                continue;
            }
        }

        if let Some((c_str, v_ch)) = map_kana_char(ch) {
            morae.push((ch.to_string(), "CV", c_str, v_ch, in_lex, in_lex && next_word_start));
            next_word_start = false;
            last_v = v_ch;
        }
        idx_c += 1;
    }
    if morae.is_empty() {
        morae.push(("あ".into(), "CV", "", 'a', true, true));
    }

    let mut phrase_lens = Vec::new();
    let mut cur_len = 0usize;
    for m in &morae {
        if m.1 == "PS" || m.1 == "PF" {
            phrase_lens.push(cur_len.max(1));
            cur_len = 0;
        } else {
            cur_len += 1;
        }
    }
    phrase_lens.push(cur_len.max(1));

    let mut gestures: Vec<PhaseGesture> = Vec::new();
    let mut p_idx = 0usize;
    let mut m_in_p = 0usize;
    let mut bunsetsu_in_p = 0usize;
    let mut m_in_word = 0usize;
    let mut prev_was_lex = false;
    let mut prev_mora_f0 = preset.base_f0_hz;

    for i in 0..morae.len() {
        let (ref lbl, kind, c_code, v_ch, is_lex, is_wstart) = morae[i];
        let next = morae.get(i + 1);
        let p_len = phrase_lens.get(p_idx).copied().unwrap_or(1);

        if kind == "PS" || kind == "PF" {
            gestures.push(PhaseGesture {
                label: lbl.clone(), kind: "PAUSE", c_kind: "none", in_lexical_word: false, is_word_start: false,
                phase_start: 0.0, phase_end: if kind == "PF" { 2.0 } else { 1.1 },
                f0_hz: preset.base_f0_hz * 0.86, voiced: 0.0, rd: 1.5,
                f1: 500.0 * preset.formant_scale, f2: 1400.0 * preset.formant_scale, f3: 2800.0 * preset.formant_scale,
                b1: 220.0, b2: 260.0, b3: 320.0, nasal_gate: 0.0, nz1: 980.0, nz2: 1980.0,
                gain: 0.0, fric_hz: 0.0, fric_bw: 650.0, fric_gain: 0.0, c_weight: 0.0, turn_strength: 0.2,
            });
            p_idx += 1;
            m_in_p = 0;
            bunsetsu_in_p = 0;
            m_in_word = 0;
            prev_was_lex = false;
            prev_mora_f0 = preset.base_f0_hz;
            continue;
        }

        if is_lex && !prev_was_lex && m_in_p > 0 {
            bunsetsu_in_p += 1;
            m_in_word = 0;
        }

        let u_phrase = (m_in_p as f64) / ((p_len.saturating_sub(1)).max(1) as f64);
        let init_low = if m_in_p == 0 && p_len > 1 { -1.4 * (1.0 - 0.25 * fast_ratio) } else { 0.0 };
        let acc_peak = if m_in_p == 1 { 1.8 * (1.0 - 0.18 * fast_ratio) } else { (1.4 - 3.6 * u_phrase).max(-2.6) };
        let bunsetsu_lift = if bunsetsu_in_p > 0 && is_lex && m_in_word <= 2 {
            (if m_in_word == 0 { 0.30 } else { 0.72 }) * (1.0 - 0.30 * fast_ratio) * 0.82_f64.powi((bunsetsu_in_p - 1) as i32)
        } else {
            0.0
        };
        let clitic_sub = if !is_lex && m_in_p > 0 { -0.45 * (1.0 - 0.20 * fast_ratio) } else { 0.0 };
        let pitch_st = clamp(init_low + acc_peak + bunsetsu_lift + clitic_sub, -2.9, 2.2);
        let q_rise = if next.map(|x| x.2 == "Q?").unwrap_or(false) { 3.8 * (1.0 - 0.18 * fast_ratio) } else { 0.0 };
        let raw_f0_m = preset.base_f0_hz * 2.0_f64.powf((pitch_st + q_rise) / 12.0);
        let f0_m = if kind == "LONG" && m_in_p > 0 && q_rise == 0.0 { prev_mora_f0 } else { raw_f0_m };
        prev_mora_f0 = f0_m;
        prev_was_lex = is_lex;
        let is_tail = next.map(|x| x.1 == "PS" || x.1 == "PF").unwrap_or(true);

        if kind == "Q" {
            gestures.push(PhaseGesture {
                label: "っ".into(), kind: "CLOSURE", c_kind: "closure", in_lexical_word: is_lex, is_word_start: is_wstart,
                phase_start: 0.0, phase_end: 1.0,
                f0_hz: f0_m, voiced: 0.0, rd: 0.95,
                f1: 300.0 * preset.formant_scale, f2: 1500.0 * preset.formant_scale, f3: 2800.0 * preset.formant_scale,
                b1: 200.0, b2: 240.0, b3: 300.0, nasal_gate: 0.0, nz1: 980.0, nz2: 1980.0,
                gain: 0.0, fric_hz: 0.0, fric_bw: 650.0, fric_gain: 0.0, c_weight: 0.72, turn_strength: 0.55,
            });
            m_in_p += 1;
            if is_lex { m_in_word += 1; }
            continue;
        }
        if kind == "N" {
            let np = next.map(|x| cons_place(x.2)).unwrap_or("");
            let (nz1, nz2, f2n) = match np {
                "labial"   => (880.0, 1850.0, 980.0),
                "alveolar" => (1060.0, 2120.0, 1660.0),
                "palatal"  => (1160.0, 2240.0, 2050.0),
                "velar"    => (1240.0, 2350.0, 1480.0),
                _          => (960.0, 1960.0, 1380.0),
            };
            let lex_g = if is_lex { 1.02 } else { 0.91 };
            gestures.push(PhaseGesture {
                label: "ん".into(), kind: "NASAL", c_kind: "nasal", in_lexical_word: is_lex, is_word_start: is_wstart,
                phase_start: 1.0, phase_end: 2.0,
                f0_hz: f0_m, voiced: 0.98, rd: clamp((if is_tail { 1.38 } else { 1.08 }) + preset.rd_offset + fast_rd_trim + if !is_lex { 0.05 } else { 0.0 }, 0.35, 2.5),
                f1: 295.0 * preset.formant_scale, f2: f2n * preset.formant_scale, f3: 2640.0 * preset.formant_scale,
                b1: 185.0 * bw_focus, b2: 235.0 * bw_focus, b3: 280.0, nasal_gate: 0.88, nz1, nz2,
                gain: (if is_tail { 0.72 } else { 0.84 }) * lex_g, fric_hz: 0.0, fric_bw: 650.0, fric_gain: 0.0, c_weight: 0.0, turn_strength: 0.45,
            });
            m_in_p += 1;
            if is_lex { m_in_word += 1; }
            continue;
        }

        let (f1, f2, f3, b1, b2, b3, v_rd) = vowel_targets(v_ch, preset.formant_scale);
        if !c_code.is_empty() && kind != "LONG" {
            let (c_kind, vc, nasal, nz1, nz2, mut f_hz, f_bw, f_g, cw, cf0) = match c_code {
                "m" | "my" => ("nasal", 0.96, 0.84, 880.0, 1860.0, 0.0, 650.0, 0.0, 0.33, -0.06),
                "n" | "ny" => ("nasal", 0.96, 0.80, 1060.0, 2120.0, 0.0, 650.0, 0.0, 0.32, -0.06),
                "s" => ("fric_vl", 0.0, 0.0, 980.0, 1980.0, 5650.0, 560.0, 0.046, 0.44, 0.30),
                "ts" => ("affr_vl", 0.0, 0.0, 980.0, 1980.0, 5450.0, 580.0, 0.045, 0.44, 0.34),
                "sh" => ("fric_vl", 0.0, 0.0, 980.0, 1980.0, 3700.0, 780.0, 0.046, 0.46, 0.30),
                "ch" => ("affr_vl", 0.0, 0.0, 980.0, 1980.0, 3650.0, 780.0, 0.045, 0.45, 0.34),
                "z" => ("fric_vd", 0.74, 0.0, 980.0, 1980.0, 5250.0, 620.0, 0.026, 0.34, -0.24),
                "j" => ("affr_vd", 0.72, 0.0, 980.0, 1980.0, 3550.0, 800.0, 0.028, 0.36, -0.24),
                "h" => ("fric_vl", 0.12, 0.0, 980.0, 1980.0, 2200.0, 1250.0, 0.036, 0.36, 0.24),
                "hy" => ("fric_vl", 0.08, 0.0, 980.0, 1980.0, 3250.0, 920.0, 0.038, 0.40, 0.28),
                "f" => ("fric_vl", 0.06, 0.0, 980.0, 1980.0, 2550.0, 1280.0, 0.038, 0.39, 0.26),
                "v" => ("fric_vd", 0.76, 0.0, 980.0, 1980.0, 2500.0, 1250.0, 0.024, 0.32, -0.22),
                "k" | "ky" => ("stop_vl", 0.0, 0.0, 980.0, 1980.0, 2400.0, 880.0, 0.030, 0.34, 0.32),
                "t" => ("stop_vl", 0.0, 0.0, 980.0, 1980.0, 4250.0, 960.0, 0.030, 0.34, 0.32),
                "p" | "py" => ("stop_vl", 0.0, 0.0, 980.0, 1980.0, 1450.0, 1220.0, 0.034, 0.34, 0.32),
                "g" | "gy" => ("stop_vd", 0.72, 0.0, 980.0, 1980.0, 2100.0, 900.0, 0.015, 0.28, -0.26),
                "d" => ("stop_vd", 0.72, 0.0, 980.0, 1980.0, 3800.0, 980.0, 0.015, 0.28, -0.28),
                "b" | "by" => ("stop_vd", 0.72, 0.0, 980.0, 1980.0, 1400.0, 1200.0, 0.016, 0.28, -0.28),
                "y" | "w" => ("glide", 1.0, 0.0, 980.0, 1980.0, 0.0, 650.0, 0.0, 0.32, 0.0),
                _ => ("tap", 0.84, 0.0, 980.0, 1980.0, 2600.0, 950.0, 0.012, 0.22, -0.08),
            };
            // Stevens/Blumstein Velar Pinch for /k, g/
            let (f2_loc, f3_loc) = if c_code == "k" || c_code == "g" {
                if v_ch == 'i' || v_ch == 'e' {
                    f_hz = if c_code == "k" { 3150.0 } else { 2750.0 };
                    (2260.0 * preset.formant_scale, 3020.0 * preset.formant_scale)
                } else if v_ch == 'a' {
                    f_hz = if c_code == "k" { 2350.0 } else { 2050.0 };
                    (1520.0 * preset.formant_scale, 2460.0 * preset.formant_scale)
                } else {
                    f_hz = if c_code == "k" { 1680.0 } else { 1520.0 };
                    (1120.0 * preset.formant_scale, 2340.0 * preset.formant_scale)
                }
            } else {
                let f2l = match cons_place(c_code) {
                    "labial" => 760.0 * preset.formant_scale,
                    "alveolar" => 1780.0 * preset.formant_scale,
                    "palatal" => 2280.0 * preset.formant_scale,
                    _ => 0.65 * f2 + 520.0 * preset.formant_scale,
                };
                (f2l, 2800.0 * preset.formant_scale)
            };
            let word_boost = if is_wstart { 1.09 } else if !is_lex { 0.92 } else { 1.0 };
            let c_gain = if c_kind == "tap" { 0.54 } else if c_kind == "stop_vd" { 0.58 } else if vc > 0.5 { 0.68 } else { 0.32 };
            gestures.push(PhaseGesture {
                label: format!("{}:C", lbl), kind: "CONSONANT", c_kind, in_lexical_word: is_lex, is_word_start: is_wstart,
                phase_start: 0.0, phase_end: 1.0,
                f0_hz: f0_m * 2.0_f64.powf(cf0 / 12.0), voiced: vc,
                rd: clamp((if vc < 0.25 { 1.45 } else { 0.98 }) + preset.rd_offset, 0.35, 2.5),
                f1: (f1 * 0.72).max(245.0), f2: f2_loc, f3: f3_loc.min(3245.0),
                b1: b1 + 55.0, b2: b2 + 65.0, b3: b3 + 70.0, nasal_gate: nasal, nz1, nz2,
                gain: c_gain,
                fric_hz: if f_hz > 0.0 { f_hz * sibilant_scale } else { 0.0 },
                fric_bw: f_bw,
                fric_gain: clamp(f_g * fast_burst_lift * word_boost, 0.0, 0.28),
                c_weight: cw, turn_strength: 0.45,
            });
        }
        let tail_rd = if is_tail { 0.36 * (1.0 - 0.35 * fast_ratio) } else { 0.0 };
        let lex_bw = if is_lex { 0.94 } else { 1.06 };
        let lex_gain = if is_lex { 1.01 } else { 0.90 };
        let lex_rd = if !is_lex { 0.05 } else { 0.0 };
        gestures.push(PhaseGesture {
            label: if kind == "LONG" { "ー".into() } else { format!("{}:V", lbl) },
            kind: "VOWEL", c_kind: "none", in_lexical_word: is_lex, is_word_start: is_wstart && c_code.is_empty(),
            phase_start: 1.0, phase_end: 2.0,
            f0_hz: f0_m, voiced: 1.0, rd: clamp(v_rd + tail_rd + preset.rd_offset + fast_rd_trim + lex_rd, 0.35, 2.5),
            f1, f2, f3, b1: b1 * bw_focus * lex_bw, b2: b2 * bw_focus * lex_bw, b3,
            nasal_gate: 0.0, nz1: 980.0, nz2: 1980.0,
            gain: clamp((if is_tail { 0.84 } else { 0.96 }) * lex_gain, 0.0, 1.0),
            fric_hz: 0.0, fric_bw: 650.0, fric_gain: 0.0, c_weight: 0.0, turn_strength: if is_tail { 0.60 } else { 0.35 },
        });
        m_in_p += 1;
        if is_lex { m_in_word += 1; }
    }

    // Constant-Tempo CV Mora Rebalance + `⟪単語⟫` vs `単語でないもの` Reallocation + `>= 68..72 ms` Comma Pause Floor
    let n_g = gestures.len();
    let mut lin_durs = vec![0.0_f64; n_g];
    for (i, g) in gestures.iter().enumerate() {
        let ph_len = (g.phase_end - g.phase_start).max(0.15);
        lin_durs[i] = match g.kind {
            "CONSONANT" => preset.mora_sec * g.c_weight * (0.22 * g.turn_strength).exp(),
            "PAUSE" => preset.mora_sec * ph_len * 0.95,
            "CLOSURE" => preset.mora_sec * 0.72,
            _ => preset.mora_sec * 0.86 * (0.16 * g.turn_strength).exp(),
        };
    }

    let mut raw_durs = lin_durs.clone();
    let ref_mora = 0.108_f64;
    if fast_ratio > 0.0 {
        let mut i = 0usize;
        while i < n_g {
            let g = &gestures[i];
            if g.kind == "CONSONANT" && i + 1 < n_g && gestures[i + 1].kind == "VOWEL" {
                let gv = &gestures[i + 1];
                let lex_sc = if gv.in_lexical_word { 1.0 + 0.05 * fast_ratio } else { 1.0 - 0.15 * fast_ratio };
                let pair_budget = (lin_durs[i] + lin_durs[i + 1]) * lex_sc;
                let sublin = ref_mora * (preset.mora_sec / ref_mora).powf(0.55 + 0.12 * ultra_ratio);
                let raw_c = sublin * g.c_weight * (0.22 * g.turn_strength).exp();
                let floor_c = consonant_floor_sec(g.c_kind, g.c_weight, ultra_ratio);
                let max_c = pair_budget * (0.43 - 0.04 * ultra_ratio);
                let v_min = (0.033 - 0.004 * ultra_ratio) * if gv.in_lexical_word { 1.0 } else { 0.86 };
                let mut dur_c = floor_c.max(raw_c.min(floor_c.max(max_c)));
                if dur_c > pair_budget - v_min && pair_budget > floor_c + 0.024 {
                    dur_c = floor_c.max(pair_budget - v_min);
                }
                raw_durs[i] = dur_c;
                raw_durs[i + 1] = v_min.max(pair_budget - dur_c);
                i += 2;
                continue;
            }
            raw_durs[i] = match g.kind {
                "CONSONANT" => consonant_floor_sec(g.c_kind, g.c_weight, ultra_ratio).max(lin_durs[i] * (1.0 - 0.08 * fast_ratio)),
                "PAUSE" => (0.072 - 0.002 * ultra_ratio).max(lin_durs[i] * (1.0 - 0.18 * fast_ratio)),
                "CLOSURE" => (0.036 - 0.002 * ultra_ratio).max(preset.mora_sec * 0.68),
                _ => {
                    let lex_sc = if g.in_lexical_word { 1.0 + 0.05 * fast_ratio } else { 1.0 - 0.15 * fast_ratio };
                    let v_min = (0.034 - 0.004 * ultra_ratio) * if g.in_lexical_word { 1.0 } else { 0.86 };
                    v_min.max(lin_durs[i] * (1.0 - 0.06 * fast_ratio) * lex_sc)
                }
            };
            i += 1;
        }

        // Strict Zero-Slowdown Guard (`sum_raw <= sum_lin`)
        let sum_lin: f64 = lin_durs.iter().sum();
        let sum_raw: f64 = raw_durs.iter().sum();
        if sum_raw > sum_lin {
            let need_trim = sum_raw - sum_lin;
            let mut elastic_pool = 0.0_f64;
            let mut min_floors = vec![0.0_f64; n_g];
            for (k, gk) in gestures.iter().enumerate() {
                min_floors[k] = match gk.kind {
                    "CONSONANT" => consonant_floor_sec(gk.c_kind, gk.c_weight, ultra_ratio),
                    "CLOSURE" => 0.036 - 0.002 * ultra_ratio,
                    "PAUSE" => 0.068,
                    _ => if gk.in_lexical_word { 0.030 - 0.003 * ultra_ratio } else { 0.024 },
                };
                elastic_pool += (raw_durs[k] - min_floors[k]).max(0.0);
            }
            if elastic_pool > 1e-5 {
                let trim_frac = (need_trim / elastic_pool).min(0.92);
                for k in 0..n_g {
                    let slack = (raw_durs[k] - min_floors[k]).max(0.0);
                    raw_durs[k] -= slack * trim_frac;
                }
            }
        }
    }

    let mut t_spans = Vec::with_capacity(n_g);
    let mut t_mids = Vec::with_capacity(n_g);
    let mut t_cur = 0.0;
    let mut best_vowel_mid = (0.15_f64, preset.base_f0_hz);
    let mut best_vowel_dur = 0.08_f64;
    let mut best_vowel_ref: Option<VowelRef> = None;
    let mut best_v_score = -1e9_f64;

    for (idx, g) in gestures.iter().enumerate() {
        let dur = raw_durs[idx];
        let tm = t_cur + 0.5 * dur;
        if g.kind == "VOWEL" {
            let v_ref = VowelRef { f0: g.f0_hz, rd: g.rd, f1: g.f1, f2: g.f2, f3: g.f3, b1: g.b1, b2: g.b2, b3: g.b3 };
            let prev_g = if idx > 0 { &gestures[idx - 1] } else { g };
            let next_g = gestures.get(idx + 1).unwrap_or(g);
            let prev_nasal = idx > 0 && prev_g.nasal_gate > 0.25;
            let next_stop = gestures.get(idx + 1).map(|nx| nx.kind == "CLOSURE" || nx.kind == "PAUSE").unwrap_or(true);
            let prev_break = idx > 0 && (prev_g.kind == "CLOSURE" || prev_g.kind == "PAUSE");
            let next_nasal = gestures.get(idx + 1).map(|nx| nx.nasal_gate > 0.25).unwrap_or(false);
            let cold_start = if t_cur < 0.020 { 0.120 } else { 0.0 };
            let f_jump = (g.f2 - prev_g.f2).abs() + (g.f2 - next_g.f2).abs() + 1.4 * ((g.f1 - prev_g.f1).abs() + (g.f1 - next_g.f1).abs());
            let same_prev_v = idx > 0 && prev_g.kind == "VOWEL" && (g.f2 - prev_g.f2).abs() < 80.0 && (g.f1 - prev_g.f1).abs() < 60.0;
            let same_next_v = gestures.get(idx + 1).map(|nx| nx.kind == "VOWEL" && (g.f2 - nx.f2).abs() < 80.0 && (g.f1 - nx.f1).abs() < 60.0).unwrap_or(false);
            let diffuse_pen = ((g.f2 - g.f1) - 1150.0).max(0.0) * 0.000065;
            let clean_choon = if g.label.starts_with('ー') && same_prev_v && !next_stop { 0.018 } else { 0.0 };
            let prev_bonus = if same_prev_v && (g.f2 - next_g.f2).abs() < 820.0 { 0.020 } else { 0.0 };
            let next_bonus = if same_next_v && prev_g.voiced > 0.5 { 0.020 } else if same_next_v { 0.006 } else { 0.0 };
            let is_occ_c = |x: &PhaseGesture| x.kind == "CONSONANT" && (x.c_kind == "tap" || x.c_kind == "stop_vd" || x.c_kind == "affr_vd");
            let occ_pen = (if is_occ_c(prev_g) { 0.028 } else { 0.0 }) + (if is_occ_c(next_g) { 0.028 } else { 0.0 });
            let f0_pen = 0.00125 * ((g.f0_hz - prev_g.f0_hz).abs() + (next_g.f0_hz - g.f0_hz).abs());
            let v_score = dur
                + prev_bonus + next_bonus + clean_choon
                + (if g.in_lexical_word { 0.004 } else { 0.0 })
                + (if !next_stop && !prev_break { 0.045 } else { -0.045 })
                + (if !prev_nasal && !next_nasal { 0.060 } else { 0.0 })
                - diffuse_pen
                - occ_pen
                - f0_pen
                - cold_start
                - 0.000045 * f_jump
                - 0.055 * (prev_g.fric_gain + next_g.fric_gain);
            if v_score > best_v_score {
                best_v_score = v_score;
                best_vowel_mid = (tm, g.f0_hz);
                best_vowel_dur = dur;
                best_vowel_ref = Some(v_ref);
            }
        }
        t_spans.push((t_cur, t_cur + dur));
        t_mids.push(tm);
        t_cur += dur;
    }

    let is_hold_kind = |k: &str| k == "VOWEL" || k == "NASAL" || k == "CLOSURE" || k == "PAUSE";
    let n_frames = ((t_cur / frame_sec).ceil() as usize).max(1);
    let mut frames = Vec::with_capacity(n_frames);
    let mut ki = 0usize;
    let mut act_i = 0usize;
    for f in 0..n_frames {
        let t = ((f as f64) + 0.5) * frame_sec;
        while ki + 1 < t_mids.len() && t > t_mids[ki + 1] {
            ki += 1;
        }
        while act_i + 1 < t_spans.len() && t >= t_spans[act_i].1 {
            act_i += 1;
        }
        let i0 = ki;
        let i1 = (ki + 1).min(n_g - 1);
        let ip = ki.saturating_sub(1);
        let inx = (ki + 2).min(n_g - 1);
        let u_lin = if i1 == i0 { 0.0 } else { clamp((t - t_mids[i0]) / (t_mids[i1] - t_mids[i0]).max(1e-5), 0.0, 1.0) };
        let (gp, g0, g1, gn) = (&gestures[ip], &gestures[i0], &gestures[i1], &gestures[inx]);
        let u_plat = warp_fast_plateau_ultra(
            u_lin,
            fast_ratio,
            is_hold_kind(g0.kind),
            is_hold_kind(g1.kind),
            ultra_ratio,
        );

        let mut gated_fg = 0.0_f64;
        let mut gated_fhz = ahead_hermite(gp.fric_hz, g0.fric_hz, g1.fric_hz, gn.fric_hz, u_lin);
        let mut gated_fbw = ahead_hermite(gp.fric_bw, g0.fric_bw, g1.fric_bw, gn.fric_bw, u_lin);
        let mut occ_mult = 1.0_f64;

        let m_lo = act_i.saturating_sub(1);
        let m_hi = (act_i + 1).min(n_g - 1);
        for m in m_lo..=m_hi {
            let cg = &gestures[m];
            let (cs, ce) = t_spans[m];
            if cg.kind == "CLOSURE" && t >= cs && t <= ce {
                let c_dur = (ce - cs).max(1e-4);
                let edge = (0.25 * c_dur).min(0.0075);
                let m_occ = if t < cs + edge {
                    0.5 + 0.5 * ((PI * (t - cs)) / edge).cos()
                } else if t > ce - edge {
                    0.5 + 0.5 * ((PI * (ce - t)) / edge).cos()
                } else {
                    0.0
                };
                if m_occ < occ_mult {
                    occ_mult = m_occ;
                }
            }
            if cg.kind == "CONSONANT" && cg.fric_gain > 1e-5 {
                let env = eval_consonant_micro_envelope(cg.c_kind, cs, ce, t);
                if cg.fric_gain * env > gated_fg {
                    gated_fg = cg.fric_gain * env;
                    gated_fhz = cg.fric_hz;
                    gated_fbw = cg.fric_bw;
                }
            }
        }

        frames.push(ControlFrame {
            f0: clamp(ahead_hermite(gp.f0_hz, g0.f0_hz, g1.f0_hz, gn.f0_hz, u_lin), 70.0, 520.0),
            voiced: clamp(ahead_hermite(gp.voiced, g0.voiced, g1.voiced, gn.voiced, u_plat) * occ_mult, 0.0, 1.0),
            rd: clamp(ahead_hermite(gp.rd, g0.rd, g1.rd, gn.rd, u_plat), 0.35, 2.5),
            f1: clamp(ahead_hermite(gp.f1, g0.f1, g1.f1, gn.f1, u_plat), 220.0, 1150.0),
            f2: clamp(ahead_hermite(gp.f2, g0.f2, g1.f2, gn.f2, u_plat), 650.0, 3450.0),
            f3: clamp(ahead_hermite(gp.f3, g0.f3, g1.f3, gn.f3, u_plat), 1500.0, 3245.0),
            b1: clamp(ahead_hermite(gp.b1, g0.b1, g1.b1, gn.b1, u_plat), 60.0, 480.0),
            b2: clamp(ahead_hermite(gp.b2, g0.b2, g1.b2, gn.b2, u_plat), 70.0, 560.0),
            b3: clamp(ahead_hermite(gp.b3, g0.b3, g1.b3, gn.b3, u_plat), 90.0, 700.0),
            nasal_gate: clamp(ahead_hermite(gp.nasal_gate, g0.nasal_gate, g1.nasal_gate, gn.nasal_gate, u_plat), 0.0, 1.0),
            nz1: clamp(ahead_hermite(gp.nz1, g0.nz1, g1.nz1, gn.nz1, u_plat), 600.0, 2600.0),
            nz2: clamp(ahead_hermite(gp.nz2, g0.nz2, g1.nz2, gn.nz2, u_plat), 1200.0, 3600.0),
            gain: clamp(ahead_hermite(gp.gain, g0.gain, g1.gain, gn.gain, u_plat) * occ_mult, 0.0, 1.2),
            noise_gain: 0.0025 * occ_mult,
            fric_hz: clamp(gated_fhz, 0.0, 7500.0),
            fric_bw: clamp(gated_fbw, 380.0, 1800.0),
            fric_gain: clamp(gated_fg, 0.0, 0.30),
        });
    }

    let mut pcm = match engine {
        EngineKind::Aris22P2Z => synth_aris_22p_2z(&frames, sr, hop),
        EngineKind::VocalTrax44 | EngineKind::Biphonic44 => {
            let n_tot = frames.len() * hop;
            let bi_mix = if engine == EngineKind::Biphonic44 { 0.34 } else { 0.0 };
            let mut src = vec![0.0; n_tot];
            let mut gains = vec![0.0; n_tot];
            let (mut ph1, mut ph2) = (0.0, 0.0);
            let mut rng: u32 = 0x2611_1718;
            for n in 0..n_tot {
                let fp = ((n as f64) / (hop as f64)).min((frames.len() - 1) as f64);
                let i0 = fp.floor() as usize;
                let i1 = (i0 + 1).min(frames.len() - 1);
                let u = fp - (i0 as f64);
                let (a, b) = (&frames[i0], &frames[i1]);
                let f0 = a.f0 + (b.f0 - a.f0) * u;
                let vc = a.voiced + (b.voiced - a.voiced) * u;
                let rd = a.rd + (b.rd - a.rd) * u;
                gains[n] = a.gain + (b.gain - a.gain) * u;
                let mut ex = 0.0;
                if f0 > 40.0 && vc > 1e-3 {
                    ph1 += f0 / (sr as f64);
                    if ph1 >= 1.0 { ph1 -= ph1.floor(); }
                    ex = eval_lf_pulse(rd, ph1) * vc;
                    if bi_mix > 0.0 {
                        ph2 += (f0 * 1.4983) / (sr as f64);
                        if ph2 >= 1.0 { ph2 -= ph2.floor(); }
                        ex = (1.0 - 0.35 * bi_mix) * ex + bi_mix * eval_lf_pulse((rd - 0.15).max(0.55), ph2) * vc;
                    }
                }
                rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
                src[n] = ex + (-1.0 + 2.0 * ((rng as f64) / 4294967296.0)) * 0.002;
            }
            let (h_blk, l_ir, n_fft) = (128usize, 1024usize, 2048usize);
            let mut ola = vec![0.0; n_tot + l_ir];
            let mut u_re = vec![0.0; n_fft];
            let mut u_im = vec![0.0; n_fft];
            let mut h_re = vec![0.0; n_fft];
            let mut h_im = vec![0.0; n_fft];
            let n_blks = (n_tot + h_blk - 1) / h_blk;
            for b_idx in 0..n_blks {
                let s0 = b_idx * h_blk;
                let sm = (s0 + (h_blk >> 1)).min(n_tot - 1);
                let fr = &frames[(sm / hop).min(frames.len() - 1)];
                let areas = formants_to_44_cell_areas(fr.f1, fr.f2, fr.f3, fr.nasal_gate);
                let ir = eval_waveguide_transfer_exact(&areas, n_fft, 0.996, 0.75, -0.85);
                u_re.fill(0.0); u_im.fill(0.0); h_re.fill(0.0); h_im.fill(0.0);
                let blen = h_blk.min(n_tot - s0);
                u_re[..blen].copy_from_slice(&src[s0..(s0 + blen)]);
                h_re[..l_ir].copy_from_slice(&ir[..l_ir]);
                fft_radix2(&mut u_re, &mut u_im, false);
                fft_radix2(&mut h_re, &mut h_im, false);
                for k in 0..n_fft {
                    let re = u_re[k] * h_re[k] - u_im[k] * h_im[k];
                    u_im[k] = u_re[k] * h_im[k] + u_im[k] * h_re[k];
                    u_re[k] = re;
                }
                fft_radix2(&mut u_re, &mut u_im, true);
                let lim = (ola.len() - s0).min(blen + l_ir - 1);
                for m in 0..lim {
                    ola[s0 + m] += u_re[m];
                }
            }
            let mut rad = vec![0.0; n_tot];
            let mut prev = 0.0;
            for n in 0..n_tot {
                rad[n] = (0.42 * ola[n] + 0.58 * (ola[n] - 0.86 * prev)) * gains[n];
                prev = ola[n];
            }
            rad
        }
    };

    // Place-shaped Wind-guarded high-band consonant resonator (> 340 Hz, dynamic bandwidth `fr.fric_bw`)
    let (mut bp1, mut bp2, mut hpx, mut hpy) = (0.0, 0.0, 0.0, 0.0);
    let hp_a = ((-2.0 * PI * 340.0) / (sr as f64)).exp();
    let mut rng: u32 = 0x51A0_C0DE;
    let mut peak = 1e-6_f64;
    for n in 0..pcm.len() {
        let fr = &frames[(n / hop).min(frames.len() - 1)];
        let mut cs = 0.0;
        if fr.fric_gain > 1e-4 && fr.fric_hz > 300.0 {
            rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
            let w = -1.0 + 2.0 * ((rng as f64) / 4294967296.0);
            let hp = hp_a * (hpy + w - hpx);
            hpx = w; hpy = hp;
            let bw = if fr.fric_bw > 100.0 { fr.fric_bw } else { 650.0 };
            let r = ((-PI * bw) / (sr as f64)).exp();
            let a1 = 2.0 * r * ((2.0 * PI * fr.fric_hz.min(0.44 * (sr as f64))) / (sr as f64)).cos();
            let a2 = -r * r;
            let y = (1.0 - r) * hp + a1 * bp1 + a2 * bp2;
            bp2 = bp1; bp1 = y;
            cs = y * fr.fric_gain * if engine == EngineKind::Aris22P2Z { 1.0 } else { 0.65 };
        } else {
            bp1 *= 0.90; bp2 *= 0.90;
        }
        pcm[n] += cs;
        peak = peak.max(pcm[n].abs());
    }
    let sc = 0.88 / peak;
    for x in pcm.iter_mut() { *x *= sc; }

    let mut audit_f0 = best_vowel_mid.1;
    if !frames.is_empty() {
        let est_per = 1.0 / audit_f0.max(60.0);
        let est_cyc = if best_vowel_dur >= 0.075 && 8.0 * est_per <= 0.80 * best_vowel_dur {
            8.0
        } else if 6.0 * est_per <= 0.88 * best_vowel_dur {
            6.0
        } else {
            4.0
        };
        let half_span_sec = 0.5 * est_cyc * est_per;
        let (mut f0_sum, mut f0_w) = (0.0, 0.0);
        for (f_idx, fr) in frames.iter().enumerate() {
            let tf = ((f_idx as f64) + 0.5) * frame_sec;
            let dist = (tf - best_vowel_mid.0).abs();
            if dist <= half_span_sec {
                let w = 0.5 + 0.5 * ((PI * dist) / half_span_sec.max(1e-5)).cos();
                f0_sum += fr.f0 * w;
                f0_w += w;
            }
        }
        if f0_w > 1e-6 {
            audit_f0 = f0_sum / f0_w;
        }
    }
    if let Some(ref mut vr) = best_vowel_ref {
        vr.f0 = audit_f0;
    }
    let audit = measure_haruko_sobriety_and_gap_ref_dur(
        &pcm,
        sr,
        audit_f0,
        best_vowel_mid.0,
        engine == EngineKind::Biphonic44,
        best_vowel_ref,
        best_vowel_dur,
    );
    let low_reg_boost = if preset.base_f0_hz < 190.0 { 0.16 * fast_ratio + 0.05 * ultra_ratio } else { 0.0 };
    let eff_brightness = clamp(preset.brightness + low_reg_boost, -1.0, 1.0);
    let eff_spaciousness = clamp(preset.spaciousness * (1.0 - 0.75 * fast_ratio), 0.0, 1.0);
    apply_diffvox_mcadams_fx(&mut pcm, sr, eff_brightness, eff_spaciousness);
    (pcm, sr, audit)
}

pub fn encode_wav_16bit(samples: &[f64], sr: u32) -> Vec<u8> {
    let data_bytes = (samples.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + data_bytes as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&sr.to_le_bytes());
    out.extend_from_slice(&(sr * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());
    for &s in samples {
        let c = clamp(s, -1.0, 1.0);
        let q = if c < 0.0 { (c * 32768.0).round() as i16 } else { (c * 32767.0).round() as i16 };
        out.extend_from_slice(&q.to_le_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_vocaltrax_matches_recurrent_waveguide() {
        let areas = formants_to_44_cell_areas(760.0, 1340.0, 2920.0, 0.0);
        let mut imp = vec![0.0; 1024];
        imp[0] = 1.0;
        let td = run_recurrent_vocaltrax(&imp, &areas, 0.996, 0.75, -0.85);
        let fd = eval_waveguide_transfer_exact(&areas, 4096, 0.996, 0.75, -0.85);
        let (mut d_sq, mut r_sq) = (0.0, 0.0);
        for i in 0..1024 {
            let d = fd[i] - td[i];
            d_sq += d * d;
            r_sq += td[i] * td[i];
        }
        let rel_err = (d_sq / r_sq).sqrt();
        assert!(rel_err < 1e-8, "Expected exact waveguide transfer error < 1e-8, got {}", rel_err);
    }

    #[test]
    fn lexical_markers_wrap_dictionary_words_and_code_identifiers_preserving_particles() {
        assert_eq!(
            split_code_identifier("encodeWav16Bit"),
            vec!["encode", "Wav", "16", "Bit"]
        );
        assert_eq!(
            split_code_identifier("parseJSON"),
            vec!["parse", "JSON"]
        );
        assert_eq!(
            split_code_identifier("get_user_id"),
            vec!["get", "user", "id"]
        );
        let marked = annotate_lexical_words("隣の客は get_user_id と計算しとんねん！");
        assert!(marked.contains("⟪となり⟫の⟪きゃく⟫わ"), "marked={}", marked);
        assert!(marked.contains("⟪げっと⟫⟪ゆーざー⟫⟪あいでぃー⟫"), "marked={}", marked);
        assert!(marked.contains("と⟪けいさん⟫しとんねん"), "marked={}", marked);
    }

    #[test]
    fn bunshinkyoku_casts_pass_dual_falsifier_gate_normal_through_2x_ultra_hayakuchi() {
        for cast in ["maru3", "mac", "robo", "pc", "nukumi"] {
            for tempo in [1.0, 1.32, 1.60, 1.85, 2.00] {
                let (pcm, sr, audit) = speak_japanese_kana_with_tempo(
                    "怒るでしかし、ちょっと待って、小さな事からこつこつと get_user_id を計算しとんねん！",
                    EngineKind::Aris22P2Z,
                    CastPreset::by_name(cast),
                    tempo,
                );
                assert!(pcm.len() > (sr / 2));
                assert_eq!(
                    audit.verdict,
                    AuditVerdict::PassSoberClean,
                    "Cast {} at tempo {}x failed audit: {:?}",
                    cast,
                    tempo,
                    audit
                );
            }
        }
    }

    fn steady_vowel(f0: f64, f1: f64, f2: f64, f3: f64, sr: usize) -> (Vec<f64>, VowelRef) {
        let v = VowelRef { f0, rd: 0.9, f1, f2, f3, b1: 140.0, b2: 175.0, b3: 230.0 };
        let fr = ControlFrame {
            f0, voiced: 1.0, rd: v.rd, f1, f2, f3, b1: v.b1, b2: v.b2, b3: v.b3,
            nasal_gate: 0.0, nz1: 950.0, nz2: 1980.0, gain: 1.0, noise_gain: 0.0025, fric_hz: 0.0, fric_bw: 650.0, fric_gain: 0.0,
        };
        (synth_aris_22p_2z(&vec![fr; 100], sr, 120), v)
    }

    fn peaking(buf: &mut [f64], sr: usize, fc: f64, gain_db: f64, q: f64) {
        let a = 10f64.powf(gain_db / 40.0);
        let w = 2.0 * PI * fc / (sr as f64);
        let al = w.sin() / (2.0 * q);
        let a0 = 1.0 + al / a;
        run_biquad(
            buf,
            (1.0 + al * a) / a0,
            (-2.0 * w.cos()) / a0,
            (1.0 - al * a) / a0,
            (-2.0 * w.cos()) / a0,
            (1.0 - al / a) / a0,
        );
    }

    #[test]
    fn boom_excess_passes_sober_vowels_and_still_flags_pharyngeal_mud() {
        let sr = 24000usize;
        for f0 in [220.0, 246.0, 280.0] {
            for (f1, f2, f3) in [(760.0, 1340.0, 2920.0), (490.0, 960.0, 2820.0), (310.0, 2560.0, 3240.0), (350.0, 1420.0, 2760.0)] {
                let (pcm, v) = steady_vowel(f0, f1, f2, f3, sr);
                let rep = measure_haruko_sobriety_and_gap_ref(&pcm, sr, f0, 0.25, false, Some(v));
                assert_eq!(rep.verdict, AuditVerdict::PassSoberClean, "sober F0={} F1={}: {:?}", f0, f1, rep);
                assert!(rep.boom_minus_core_db.abs() < 1.0, "sober excess should be ~0 dB: {:?}", rep);
            }
        }
        let (mut pcm, v) = steady_vowel(246.0, 760.0, 1340.0, 2920.0, sr);
        peaking(&mut pcm, sr, 246.0, 20.0, 1.5);
        peaking(&mut pcm, sr, 380.0, 10.0, 2.0);
        let rep = measure_haruko_sobriety_and_gap_ref(&pcm, sr, 246.0, 0.25, false, Some(v));
        assert_eq!(rep.verdict, AuditVerdict::FailDrunkSlur, "boomy vowel must fail: {:?}", rep);
    }
}
