//! Zero-dependency pure-DSP MIMI R22 ("Genesis Heavyweight Unified Neural Slayer") phone recognizer.
//!
//! Exact algorithmic mirror of `dsp22.py`, `lm22.py`, and `model22.py`:
//!   - Single continuous physical speech-presence posterior field `p_sp(t) = P_utt * e_sp(t)`
//!   - Continuous FS01 periodic/aperiodic Wiener+Harmonic-Comb cleaner (zero SNR cliffs)
//!   - Continuous `v_core`-weighted 1-pass blind `VesselOp^-1` (lambda in 0.80..1.32) + weighted CMVN
//!   - ±120 ms 9-frame splice (396 dims) -> Context-Aware Fisher LDA (64 dims)
//!   - Explicit Degree-2 Quadratic Basis (1,055 terms, zero hidden layers, zero neural weights)
//!   - Single Unified Semi-Markov Graph DP Kernel powering both 5-gram decode and `--align-file`

use std::env;
use std::f64::consts::PI;
use std::fs;
use std::path::Path;
use std::time::Instant;

const MAGIC: &[u8; 8] = b"MIMI22\x00\x01";
const SR: usize = 16_000;
const FRAME_LEN: usize = 400;
const HOP_LEN: usize = 160;
const N_FFT: usize = 512;
const N_BINS: usize = N_FFT / 2 + 1;
const N_MELS: usize = 24;
const N_CEP: usize = 16;
const F_MIN: f64 = 120.0;
const F_MAX: f64 = 7600.0;
const PRE_EMPH: f64 = 0.95;

const C_FRAME: usize = 44;
const OFFSETS: [isize; 9] = [-12, -7, -4, -2, 0, 2, 4, 7, 12];
const WIN_DIM: usize = C_FRAME * 9; // 396
const LDA_DIM: usize = 72;
const QUAD_ORDER: usize = 52;
const QUAD_DIM: usize = 1 + LDA_DIM + (QUAD_ORDER * (QUAD_ORDER + 1)) / 2; // 1451
const N_CLASSES: usize = 10;

const CMVN_STD_FLOOR: f64 = 0.15;
const MOTION_RADIUS: usize = 24;
const MOTION_SIGMA: f64 = 12.0;
const QUAD_CLIP: f32 = 4.0;
const QUAD_SCALE: f32 = 0.35;

const PUTT_FAST_REJECT: f64 = 0.15;
const SP_EPS: f64 = 1e-4;
const SP_PRIOR_SCALE: f64 = 1.5;
const DECIM3_FIR: [f64; 9] = [0.014, 0.046, 0.118, 0.202, 0.240, 0.202, 0.118, 0.046, 0.014];

fn f16_to_f64(bits: u16) -> f64 {
    let sign = ((bits >> 15) & 1) as u32;
    let exp = ((bits >> 10) & 0x1f) as i32;
    let mant = (bits & 0x03ff) as u32;
    let val = if exp == 0 {
        if mant == 0 {
            0.0
        } else {
            (mant as f64) * 2.0f64.powi(-24)
        }
    } else if exp == 31 {
        if mant == 0 { f64::INFINITY } else { f64::NAN }
    } else {
        (1.0 + (mant as f64) / 1024.0) * 2.0f64.powi(exp - 15)
    };
    if sign != 0 { -val } else { val }
}

fn fft_radix2(re: &mut [f64], im: &mut [f64], inverse: bool) {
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
    let sign = if inverse { 1.0 } else { -1.0 };
    let mut len = 2usize;
    while len <= n {
        let ang = sign * 2.0 * PI / (len as f64);
        let (wlen_r, wlen_i) = (ang.cos(), ang.sin());
        let half = len >> 1;
        let mut i = 0;
        while i < n {
            let (mut wr, mut wi) = (1.0, 0.0);
            for k in 0..half {
                let u_r = re[i + k];
                let u_i = im[i + k];
                let v_r = re[i + k + half] * wr - im[i + k + half] * wi;
                let v_i = re[i + k + half] * wi + im[i + k + half] * wr;
                re[i + k] = u_r + v_r;
                im[i + k] = u_i + v_i;
                re[i + k + half] = u_r - v_r;
                im[i + k + half] = u_i - v_i;
                let nwr = wr * wlen_r - wi * wlen_i;
                wi = wr * wlen_i + wi * wlen_r;
                wr = nwr;
            }
            i += len;
        }
        len <<= 1;
    }
    if inverse {
        let inv = 1.0 / (n as f64);
        for k in 0..n {
            re[k] *= inv;
            im[k] *= inv;
        }
    }
}

fn hz_to_mel(hz: f64) -> f64 {
    2595.0 * (1.0 + hz / 700.0).log10()
}

fn mel_to_hz(mel: f64) -> f64 {
    700.0 * (10.0f64.powf(mel / 2595.0) - 1.0)
}

fn percentile(vals: &[f64], p: f64) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    let mut s = vals.to_vec();
    s.sort_by(|a, b| a.total_cmp(b));
    let pos = (p / 100.0) * ((s.len() - 1) as f64);
    let lo = pos.floor() as usize;
    let hi = (lo + 1).min(s.len() - 1);
    let frac = pos - (lo as f64);
    s[lo] * (1.0 - frac) + s[hi] * frac
}

fn phone_class_id(sym: &str) -> usize {
    match sym {
        "sil" | "pau" | "sp" | "_" => 0,
        "a" | "e" | "o" => 1,
        "i" | "u" | "I" | "U" => 2,
        "N" | "m" | "n" | "my" | "ny" => 3,
        "cl" => 4,
        "b" | "d" | "g" | "by" | "gy" => 5,
        "p" | "t" | "k" | "py" | "ky" => 6,
        "s" | "sh" | "f" | "h" | "hy" | "ts" | "ch" => 7,
        "z" | "j" | "v" => 8,
        _ => 9,
    }
}

struct DspTables {
    mel_bank: Vec<[f64; N_BINS]>,
    mel_hz: [f64; N_MELS],
    bin_freqs: [f64; N_BINS],
    hann: [f64; FRAME_LEN],
    tilt_basis: [f64; N_MELS],
    tilt_norm2: f64,
    dct: [[f64; N_MELS]; N_CEP],
    motion_kernel: [f64; 2 * MOTION_RADIUS + 1],
}

impl DspTables {
    fn new() -> Self {
        let m_lo = hz_to_mel(F_MIN);
        let m_hi = hz_to_mel(F_MAX);
        let mut hz_pts = [0.0; N_MELS + 2];
        for i in 0..(N_MELS + 2) {
            let m = m_lo + (m_hi - m_lo) * (i as f64) / ((N_MELS + 1) as f64);
            hz_pts[i] = mel_to_hz(m);
        }
        let bin_hz = (SR as f64) / (N_FFT as f64);
        let mut bin_freqs = [0.0; N_BINS];
        for b in 0..N_BINS {
            bin_freqs[b] = (b as f64) * bin_hz;
        }
        let mut mel_bank = vec![[0.0; N_BINS]; N_MELS];
        let mut mel_hz = [0.0; N_MELS];
        for m in 0..N_MELS {
            let (fl, fc, fr) = (hz_pts[m], hz_pts[m + 1], hz_pts[m + 2]);
            mel_hz[m] = fc;
            let mut sum = 0.0;
            for b in 0..N_BINS {
                let f = bin_freqs[b];
                let up = (f - fl) / (fc - fl).max(1e-9);
                let dn = (fr - f) / (fr - fc).max(1e-9);
                let w = up.min(dn).max(0.0);
                mel_bank[m][b] = w;
                sum += w;
            }
            if sum > 1e-12 {
                for b in 0..N_BINS {
                    mel_bank[m][b] /= sum;
                }
            }
        }
        let mut hann = [0.0; FRAME_LEN];
        for i in 0..FRAME_LEN {
            hann[i] = 0.5 - 0.5 * (2.0 * PI * (i as f64) / (FRAME_LEN as f64)).cos();
        }
        let mut log_f = [0.0; N_MELS];
        let mut mean_lf = 0.0;
        for m in 0..N_MELS {
            log_f[m] = (mel_hz[m] / 1000.0).ln();
            mean_lf += log_f[m];
        }
        mean_lf /= N_MELS as f64;
        let mut tilt_basis = [0.0; N_MELS];
        let mut tilt_norm2 = 0.0;
        for m in 0..N_MELS {
            tilt_basis[m] = log_f[m] - mean_lf;
            tilt_norm2 += tilt_basis[m] * tilt_basis[m];
        }
        let mut dct = [[0.0; N_MELS]; N_CEP];
        let scale = (2.0 / (N_MELS as f64)).sqrt();
        for k in 0..N_CEP {
            let kk = (k + 1) as f64;
            for m in 0..N_MELS {
                dct[k][m] = scale * (PI * kk * ((m as f64) + 0.5) / (N_MELS as f64)).cos();
            }
        }
        let mut motion_kernel = [0.0; 2 * MOTION_RADIUS + 1];
        let mut mk_sum = 0.0;
        for i in 0..(2 * MOTION_RADIUS + 1) {
            let d = (i as isize - MOTION_RADIUS as isize) as f64;
            let w = (-0.5 * (d / MOTION_SIGMA) * (d / MOTION_SIGMA)).exp();
            motion_kernel[i] = w;
            mk_sum += w;
        }
        for w in &mut motion_kernel {
            *w /= mk_sum;
        }
        Self {
            mel_bank,
            mel_hz,
            bin_freqs,
            hann,
            tilt_basis,
            tilt_norm2,
            dct,
            motion_kernel,
        }
    }
}

fn read_wav_16k(path: &Path) -> Result<Vec<f64>, String> {
    let data = fs::read(path).map_err(|e| format!("read {}: {e}", path.display()))?;
    if data.len() < 44 || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err(format!("invalid WAV header: {}", path.display()));
    }
    let mut off = 12usize;
    let mut channels = 1u16;
    let mut sr = SR as u32;
    let mut bits = 16u16;
    let mut audio_fmt = 1u16;
    let mut pcm_range: Option<(usize, usize)> = None;
    while off + 8 <= data.len() {
        let id = &data[off..off + 4];
        let sz = u32::from_le_bytes(data[off + 4..off + 8].try_into().unwrap()) as usize;
        off += 8;
        if off + sz > data.len() {
            break;
        }
        if id == b"fmt " && sz >= 16 {
            audio_fmt = u16::from_le_bytes(data[off..off + 2].try_into().unwrap());
            channels = u16::from_le_bytes(data[off + 2..off + 4].try_into().unwrap());
            sr = u32::from_le_bytes(data[off + 4..off + 8].try_into().unwrap());
            bits = u16::from_le_bytes(data[off + 14..off + 16].try_into().unwrap());
        } else if id == b"data" {
            pcm_range = Some((off, off + sz));
        }
        off += sz + (sz & 1);
    }
    let (d0, d1) = pcm_range.ok_or_else(|| "missing WAV data chunk".to_string())?;
    if audio_fmt != 1 || bits != 16 {
        return Err(format!("unsupported WAV format fmt={audio_fmt} bits={bits}"));
    }
    let n_frames = (d1 - d0) / (2 * (channels as usize));
    let mut x = Vec::with_capacity(n_frames);
    let ch = channels as usize;
    for i in 0..n_frames {
        let mut acc = 0.0;
        for c in 0..ch {
            let p = d0 + (i * ch + c) * 2;
            let s = i16::from_le_bytes([data[p], data[p + 1]]) as f64;
            acc += s / 32768.0;
        }
        x.push(acc / (ch as f64));
    }
    if sr as usize == SR {
        return Ok(x);
    }
    if sr == 48_000 {
        let n = x.len();
        let mut filt = vec![0.0; n];
        for i in 0..n {
            let mut acc = 0.0;
            for k in 0..9 {
                let idx = (i as isize + k as isize - 4).clamp(0, (n - 1) as isize) as usize;
                acc += x[idx] * DECIM3_FIR[k];
            }
            filt[i] = acc;
        }
        let mut out = Vec::with_capacity((n + 2) / 3);
        let mut i = 0;
        while i < n {
            out.push(filt[i]);
            i += 3;
        }
        return Ok(out);
    }
    let n_out = (((x.len() as f64) * (SR as f64)) / (sr as f64)).round().max(1.0) as usize;
    let mut out = Vec::with_capacity(n_out);
    let step = (x.len().saturating_sub(1) as f64) / ((n_out.saturating_sub(1)).max(1) as f64);
    for i in 0..n_out {
        let pos = (i as f64) * step;
        let lo = (pos.floor() as usize).min(x.len().saturating_sub(1));
        let hi = (lo + 1).min(x.len().saturating_sub(1));
        let fr = pos - (lo as f64);
        out.push(x[lo] * (1.0 - fr) + x[hi] * fr);
    }
    Ok(out)
}

struct PhoneLM5 {
    p_cnt: usize,
    bigram_nll: Vec<f64>,   // [P * P]
    n_states: usize,
    backoff_state: Vec<u32>,
    backoff_nll: Vec<f64>,
    last_phone: Vec<u8>,
    trans_off: Vec<u32>,
    trans_p: Vec<u8>,
    trans_nll: Vec<f64>,
    child_off: Vec<u32>,
    child_p: Vec<u8>,
    child_s: Vec<u32>,
}

impl PhoneLM5 {
    fn cost(&self, state: usize, next_p: usize, use_high_order: bool) -> f64 {
        if !use_high_order || state < self.p_cnt {
            let prev_p = if state < self.n_states { self.last_phone[state] as usize } else { 0 };
            return self.bigram_nll[prev_p * self.p_cnt + next_p];
        }
        let mut cur = state;
        let mut acc = 0.0;
        let target = next_p as u8;
        while cur >= self.p_cnt {
            let lo = self.trans_off[cur] as usize;
            let hi = self.trans_off[cur + 1] as usize;
            let slice = &self.trans_p[lo..hi];
            if let Ok(pos) = slice.binary_search(&target) {
                return acc + self.trans_nll[lo + pos];
            }
            acc += self.backoff_nll[cur];
            cur = self.backoff_state[cur] as usize;
        }
        let prev_p = self.last_phone[cur] as usize;
        acc + self.bigram_nll[prev_p * self.p_cnt + next_p]
    }

    fn advance(&self, state: usize, next_p: usize, use_high_order: bool) -> usize {
        if next_p == 0 {
            return 0;
        }
        if !use_high_order {
            return next_p;
        }
        let mut cur = state;
        let target = next_p as u8;
        loop {
            let lo = self.child_off[cur] as usize;
            let hi = self.child_off[cur + 1] as usize;
            let slice = &self.child_p[lo..hi];
            if let Ok(pos) = slice.binary_search(&target) {
                return self.child_s[lo + pos] as usize;
            }
            if cur == 0 {
                return next_p;
            }
            cur = self.backoff_state[cur] as usize;
        }
    }
}

struct Mimi22Model {
    vocab: Vec<String>,
    p_cls: Vec<usize>,
    canon_mu: [f64; N_MELS],
    canon_std: [f64; N_MELS],
    center: [f32; WIN_DIM],
    // Transposed column-major [OUT, IN] for contiguous SIMD dot products!
    a_t: Vec<f32>,          // [LDA_DIM * WIN_DIM]
    w_phase_t: Vec<f32>,    // [3*P * QUAD_DIM]
    lp_phase: Vec<f64>,     // [3*P]
    w_phone_t: Vec<f32>,    // [P * QUAD_DIM]
    lp_phone: Vec<f64>,     // [P]
    w_bound_t: Vec<f32>,    // [100 * QUAD_DIM]
    lp_bound: Vec<f64>,     // [100]
    dur_mu: Vec<f64>,
    dur_sd: Vec<f64>,
    dur_min: Vec<usize>,
    dur_max: Vec<usize>,
    lm: PhoneLM5,
}

impl Mimi22Model {
    fn load(path: &Path) -> Result<Self, String> {
        let data = fs::read(path).map_err(|e| format!("read {}: {e}", path.display()))?;
        if data.len() < 24 || &data[0..8] != MAGIC {
            return Err("invalid .mimi22 magic".to_string());
        }
        let mut off = 8usize;
        let take_u16 = |o: &mut usize| -> u16 {
            let v = u16::from_le_bytes(data[*o..*o + 2].try_into().unwrap());
            *o += 2;
            v
        };
        let take_u32 = |o: &mut usize| -> u32 {
            let v = u32::from_le_bytes(data[*o..*o + 4].try_into().unwrap());
            *o += 4;
            v
        };
        let p_cnt = take_u16(&mut off) as usize;
        let wdim = take_u16(&mut off) as usize;
        let ldim = take_u16(&mut off) as usize;
        let qord = take_u16(&mut off) as usize;
        let ncls = take_u16(&mut off) as usize;
        let cfr = take_u16(&mut off) as usize;
        if (wdim, ldim, qord, ncls, cfr) != (WIN_DIM, LDA_DIM, QUAD_ORDER, N_CLASSES, C_FRAME) {
            return Err(format!("incompatible .mimi22 dims ({wdim},{ldim},{qord},{ncls},{cfr})"));
        }
        let vlen = take_u32(&mut off) as usize;
        let vocab_str = std::str::from_utf8(&data[off..off + vlen]).map_err(|e| e.to_string())?;
        let vocab: Vec<String> = vocab_str.split('\n').map(|s| s.to_string()).collect();
        let p_cls: Vec<usize> = vocab.iter().map(|s| phone_class_id(s)).collect();
        off += vlen;

        let take_f32_as_f64 = |o: &mut usize, n: usize| -> Vec<f64> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                out.push(f32::from_le_bytes(data[*o..*o + 4].try_into().unwrap()) as f64);
                *o += 4;
            }
            out
        };
        let take_f32 = |o: &mut usize, n: usize| -> Vec<f32> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                out.push(f32::from_le_bytes(data[*o..*o + 4].try_into().unwrap()));
                *o += 4;
            }
            out
        };
        let take_f16_as_f32 = |o: &mut usize, n: usize| -> Vec<f32> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let bits = u16::from_le_bytes(data[*o..*o + 2].try_into().unwrap());
                out.push(f16_to_f64(bits) as f32);
                *o += 2;
            }
            out
        };
        let take_f16_as_f64 = |o: &mut usize, n: usize| -> Vec<f64> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let bits = u16::from_le_bytes(data[*o..*o + 2].try_into().unwrap());
                out.push(f16_to_f64(bits));
                *o += 2;
            }
            out
        };
        let take_i16 = |o: &mut usize, n: usize| -> Vec<usize> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let v = i16::from_le_bytes(data[*o..*o + 2].try_into().unwrap());
                out.push(v.max(1) as usize);
                *o += 2;
            }
            out
        };
        let take_u32_vec = |o: &mut usize, n: usize| -> Vec<u32> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                out.push(u32::from_le_bytes(data[*o..*o + 4].try_into().unwrap()));
                *o += 4;
            }
            out
        };
        let take_u8_vec = |o: &mut usize, n: usize| -> Vec<u8> {
            let out = data[*o..*o + n].to_vec();
            *o += n;
            out
        };

        let transpose = |src: &[f32], rows: usize, cols: usize| -> Vec<f32> {
            let mut dst = vec![0.0f32; rows * cols];
            for r in 0..rows {
                let rb = r * cols;
                for c in 0..cols {
                    dst[c * rows + r] = src[rb + c];
                }
            }
            dst
        };

        let cm = take_f32_as_f64(&mut off, N_MELS);
        let cs = take_f32_as_f64(&mut off, N_MELS);
        let mut canon_mu = [0.0; N_MELS];
        let mut canon_std = [0.0; N_MELS];
        canon_mu.copy_from_slice(&cm);
        canon_std.copy_from_slice(&cs);

        let cen_v = take_f32(&mut off, WIN_DIM);
        let mut center = [0.0f32; WIN_DIM];
        center.copy_from_slice(&cen_v);

        let a_raw = take_f16_as_f32(&mut off, WIN_DIM * LDA_DIM);
        let a_t = transpose(&a_raw, WIN_DIM, LDA_DIM);

        let wp_raw = take_f16_as_f32(&mut off, QUAD_DIM * (3 * p_cnt));
        let w_phase_t = transpose(&wp_raw, QUAD_DIM, 3 * p_cnt);
        let lp_phase = take_f32_as_f64(&mut off, 3 * p_cnt);

        let wph_raw = take_f16_as_f32(&mut off, QUAD_DIM * p_cnt);
        let w_phone_t = transpose(&wph_raw, QUAD_DIM, p_cnt);
        let lp_phone = take_f32_as_f64(&mut off, p_cnt);

        let cc = N_CLASSES * N_CLASSES;
        let wb_raw = take_f16_as_f32(&mut off, QUAD_DIM * cc);
        let w_bound_t = transpose(&wb_raw, QUAD_DIM, cc);
        let lp_bound = take_f32_as_f64(&mut off, cc);

        let dur_mu = take_f32_as_f64(&mut off, p_cnt);
        let dur_sd = take_f32_as_f64(&mut off, p_cnt);
        let dur_min = take_i16(&mut off, p_cnt);
        let dur_max = take_i16(&mut off, p_cnt);

        // PhoneLM5 header & tables
        let lm_p = take_u16(&mut off) as usize;
        let _lm_depth = take_u16(&mut off);
        let n_states = take_u32(&mut off) as usize;
        let n_tr = take_u32(&mut off) as usize;
        let n_ch = take_u32(&mut off) as usize;
        let _reserved = take_u32(&mut off);
        if lm_p != p_cnt {
            return Err("LM vocab size mismatch".to_string());
        }
        let bigram_nll = take_f16_as_f64(&mut off, p_cnt * p_cnt);
        let _unigram_nll = take_f16_as_f64(&mut off, p_cnt);
        let backoff_state = take_u32_vec(&mut off, n_states);
        let backoff_nll = take_f32_as_f64(&mut off, n_states);
        let last_phone = take_u8_vec(&mut off, n_states);
        let trans_off = take_u32_vec(&mut off, n_states + 1);
        let trans_p = take_u8_vec(&mut off, n_tr);
        let trans_nll = take_f16_as_f64(&mut off, n_tr);
        let child_off = take_u32_vec(&mut off, n_states + 1);
        let child_p = take_u8_vec(&mut off, n_ch);
        let child_s = take_u32_vec(&mut off, n_ch);

        let lm = PhoneLM5 {
            p_cnt,
            bigram_nll,
            n_states,
            backoff_state,
            backoff_nll,
            last_phone,
            trans_off,
            trans_p,
            trans_nll,
            child_off,
            child_p,
            child_s,
        };

        Ok(Self {
            vocab,
            p_cls,
            canon_mu,
            canon_std,
            center,
            a_t,
            w_phase_t,
            lp_phase,
            w_phone_t,
            lp_phone,
            w_bound_t,
            lp_bound,
            dur_mu,
            dur_sd,
            dur_min,
            dur_max,
            lm,
        })
    }
}

fn warp_mel(mel: &[[f64; N_MELS]], lam: f64, mel_hz: &[f64; N_MELS]) -> Vec<[f64; N_MELS]> {
    if (lam - 1.0).abs() < 1e-6 {
        return mel.to_vec();
    }
    let mut lo_idx = [0usize; N_MELS];
    let mut hi_idx = [0usize; N_MELS];
    let mut frac = [0.0f64; N_MELS];
    for m in 0..N_MELS {
        let hz = mel_hz[m] * lam;
        let pos = if hz <= mel_hz[0] {
            0.0
        } else if hz >= mel_hz[N_MELS - 1] {
            (N_MELS - 1) as f64
        } else {
            let mut k = 0;
            while k + 1 < N_MELS && mel_hz[k + 1] < hz {
                k += 1;
            }
            (k as f64) + (hz - mel_hz[k]) / (mel_hz[k + 1] - mel_hz[k]).max(1e-9)
        };
        let lo = pos.floor() as usize;
        lo_idx[m] = lo;
        hi_idx[m] = (lo + 1).min(N_MELS - 1);
        frac[m] = pos - (lo as f64);
    }
    let mut out = vec![[0.0; N_MELS]; mel.len()];
    for t in 0..mel.len() {
        for m in 0..N_MELS {
            out[t][m] = mel[t][lo_idx[m]] * (1.0 - frac[m]) + mel[t][hi_idx[m]] * frac[m];
        }
    }
    out
}

fn track_noise_floor(mel: &[[f64; N_MELS]], win_frames: usize, stride: usize, pct: f64) -> Vec<[f64; N_MELS]> {
    let t_len = mel.len();
    let mut out = vec![[0.0; N_MELS]; t_len];
    if t_len == 0 {
        return out;
    }
    if t_len <= win_frames {
        let mut col = vec![0.0; t_len];
        for b in 0..N_MELS {
            for t in 0..t_len { col[t] = mel[t][b]; }
            let pv = percentile(&col, pct);
            for t in 0..t_len { out[t][b] = pv; }
        }
        return out;
    }
    let half = win_frames / 2;
    let mut anchors: Vec<usize> = (0..t_len).step_by(stride).collect();
    if *anchors.last().unwrap() != t_len - 1 {
        anchors.push(t_len - 1);
    }
    let mut est = vec![[0.0; N_MELS]; anchors.len()];
    let mut buf = Vec::with_capacity(win_frames + 2);
    for (ai, &c) in anchors.iter().enumerate() {
        let lo = c.saturating_sub(half);
        let hi = (c + half + 1).min(t_len);
        for b in 0..N_MELS {
            buf.clear();
            for t in lo..hi { buf.push(mel[t][b]); }
            est[ai][b] = percentile(&buf, pct);
        }
    }
    for t in 0..t_len {
        let mut ai = 0;
        while ai + 1 < anchors.len() && anchors[ai + 1] < t { ai += 1; }
        let ai2 = (ai + 1).min(anchors.len() - 1);
        let fr = if ai == ai2 {
            0.0
        } else {
            (t - anchors[ai]) as f64 / ((anchors[ai2] - anchors[ai]) as f64)
        };
        for b in 0..N_MELS {
            out[t][b] = est[ai][b] * (1.0 - fr) + est[ai2][b] * fr;
        }
    }
    out
}

#[inline]
fn dot_f32(a: &[f32], b: &[f32]) -> f32 {
    let n = a.len();
    let chunks = n / 8;
    let mut s0 = 0.0f32;
    let mut s1 = 0.0f32;
    let mut s2 = 0.0f32;
    let mut s3 = 0.0f32;
    let mut s4 = 0.0f32;
    let mut s5 = 0.0f32;
    let mut s6 = 0.0f32;
    let mut s7 = 0.0f32;
    let mut i = 0usize;
    for _ in 0..chunks {
        s0 += a[i] * b[i];
        s1 += a[i + 1] * b[i + 1];
        s2 += a[i + 2] * b[i + 2];
        s3 += a[i + 3] * b[i + 3];
        s4 += a[i + 4] * b[i + 4];
        s5 += a[i + 5] * b[i + 5];
        s6 += a[i + 6] * b[i + 6];
        s7 += a[i + 7] * b[i + 7];
        i += 8;
    }
    let mut acc = ((s0 + s1) + (s2 + s3)) + ((s4 + s5) + (s6 + s7));
    while i < n {
        acc += a[i] * b[i];
        i += 1;
    }
    acc
}

#[inline]
fn sigmoid(x: f64) -> f64 {
    1.0 / (1.0 + (-x.clamp(-40.0, 40.0)).exp())
}

fn conv_zero_pad_1d(arr: &[f64], kernel: &[f64]) -> Vec<f64> {
    let n = arr.len();
    let r = kernel.len() / 2;
    let mut out = vec![0.0; n];
    for t in 0..n {
        let mut s = 0.0;
        for (k, &wk) in kernel.iter().enumerate() {
            let idx = t as isize + k as isize - r as isize;
            if idx >= 0 && (idx as usize) < n {
                s += wk * arr[idx as usize];
            }
        }
        out[t] = s;
    }
    out
}

fn weighted_percentile(vals: &[f64], weights: &[f64], pct: f64) -> f64 {
    let n = vals.len();
    if n == 0 {
        return 0.0;
    }
    let w_tot: f64 = weights.iter().sum();
    if w_tot <= 1e-12 {
        return percentile(vals, pct);
    }
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| vals[a].total_cmp(&vals[b]).then_with(|| a.cmp(&b)));
    let target = (pct / 100.0) * w_tot;
    let mut acc = 0.0;
    for &i in &idx {
        acc += weights[i];
        if acc >= target {
            return vals[i];
        }
    }
    vals[*idx.last().unwrap()]
}

fn delta_1d(arr: &[f64]) -> Vec<f64> {
    let n = arr.len();
    let mut out = vec![0.0; n];
    if n <= 1 {
        return out;
    }
    for t in 0..n {
        let m2 = t.saturating_sub(2);
        let m1 = t.saturating_sub(1);
        let p1 = (t + 1).min(n - 1);
        let p2 = (t + 2).min(n - 1);
        out[t] = 0.5 * (arr[p1] - arr[m1]) + 0.25 * (arr[p2] - arr[m2]);
    }
    out
}

#[derive(Clone, Copy)]
struct DecodeFlags {
    use_vessel: bool,
    use_noise: bool,
    use_comb: bool,
    use_bound: bool,
    use_lm5: bool,
    beam_size: usize,
    ac_scale: f64,
    lm_w: f64,
    dur_w: f64,
    bound_w: f64,
    phone_pen: f64,
}

enum PhoneGraph<'a> {
    Lm5 {
        model: &'a Mimi22Model,
        use_lm5: bool,
        beam_size: usize,
    },
    Align {
        model: &'a Mimi22Model,
        seq: &'a [usize],
        lm_after: Vec<usize>,
        use_lm5: bool,
    },
}

impl<'a> PhoneGraph<'a> {
    fn new_align(model: &'a Mimi22Model, seq: &'a [usize], use_lm5: bool) -> Self {
        let mut lm_after = Vec::with_capacity(seq.len());
        let mut h = 0usize;
        for &p in seq {
            h = model.lm.advance(h, p, use_lm5);
            lm_after.push(h);
        }
        Self::Align { model, seq, lm_after, use_lm5 }
    }

    fn beam_size(&self) -> usize {
        match self {
            Self::Lm5 { beam_size, .. } => *beam_size,
            Self::Align { .. } => 64,
        }
    }

    fn max_state_id(&self) -> usize {
        match self {
            Self::Lm5 { model, .. } => model.lm.n_states.max(1),
            Self::Align { seq, .. } => 2 * seq.len() + 1,
        }
    }

    fn keep_sil_in_beam(&self) -> bool {
        matches!(self, Self::Lm5 { .. })
    }

    fn dur_bounds(&self, p: usize) -> (usize, usize) {
        match self {
            Self::Lm5 { model, .. } => (model.dur_min[p], model.dur_max[p]),
            Self::Align { model, .. } => {
                if p == 0 { (1, 60) } else { (1, model.dur_max[p].max(36)) }
            }
        }
    }

    fn max_d_all(&self) -> usize {
        match self {
            Self::Lm5 { model, .. } => *model.dur_max.iter().max().unwrap_or(&30),
            Self::Align { .. } => 60,
        }
    }

    fn is_final(&self, state: u32) -> bool {
        match self {
            Self::Lm5 { .. } => true,
            Self::Align { seq, .. } => {
                let m = seq.len() as u32;
                state == 2 * m - 1 || state == 2 * m
            }
        }
    }

    fn expand_frame(
        &self,
        t0: usize,
        t_len: usize,
        active: &[(u32, f64, i32, i32, u8)],
        bound_nll: &[f64],
        flags: DecodeFlags,
        out_exp: &mut Vec<(usize, Vec<(u32, f64, usize)>)>,
    ) {
        out_exp.clear();
        let cc = N_CLASSES * N_CLASSES;
        let use_b = flags.use_bound && t0 > 0;
        let b_off = t0 * cc;
        match self {
            Self::Lm5 { model, use_lm5, .. } => {
                let p_cnt = model.vocab.len();
                let mut raw: Vec<(u32, f64, usize)> = Vec::with_capacity(active.len());
                for p in 0..p_cnt {
                    let (lo_d, hi_d_raw) = self.dur_bounds(p);
                    if hi_d_raw.min(t_len - t0) < lo_d { continue; }
                    let pen = if p == 0 { 0.0 } else { flags.phone_pen };
                    let c_cur = model.p_cls[p];
                    raw.clear();
                    for (b_idx, &(h0, c0, _, _, _)) in active.iter().enumerate() {
                        let h0u = h0 as usize;
                        let prev_p = model.lm.last_phone[h0u] as usize;
                        let (tr_c, bc) = if prev_p == 0 && p == 0 {
                            (0.0, 0.0)
                        } else {
                            let lc = flags.lm_w * model.lm.cost(h0u, p, *use_lm5);
                            let bv = if use_b {
                                flags.bound_w * bound_nll[b_off + model.p_cls[prev_p] * N_CLASSES + c_cur]
                            } else {
                                0.0
                            };
                            (lc, bv)
                        };
                        let nh = model.lm.advance(h0u, p, *use_lm5) as u32;
                        raw.push((nh, c0 + tr_c + bc + pen, b_idx));
                    }
                    raw.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.total_cmp(&b.1)).then_with(|| a.2.cmp(&b.2)));
                    let mut dedup: Vec<(u32, f64, usize)> = Vec::with_capacity(16);
                    let mut last_nh = u32::MAX;
                    for &it in &raw {
                        if it.0 != last_nh {
                            dedup.push(it);
                            last_nh = it.0;
                        }
                    }
                    dedup.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
                    dedup.truncate(8);
                    if !dedup.is_empty() {
                        out_exp.push((p, dedup));
                    }
                }
            }
            Self::Align { model, seq, lm_after, use_lm5 } => {
                let p_cnt = model.vocab.len();
                let m = seq.len();
                let rem = t_len - t0;
                let mut by_p: Vec<Vec<(u32, f64, usize)>> = vec![Vec::new(); p_cnt];

                for (b_idx, &(st_u, c0, _, _, _)) in active.iter().enumerate() {
                    let st = st_u as usize;
                    if st == 0 {
                        if rem > m {
                            by_p[0].push((0, c0, b_idx));
                        }
                        let p0 = seq[0];
                        let tr_c = flags.lm_w * model.lm.cost(0, p0, *use_lm5);
                        let bc = if use_b { flags.bound_w * bound_nll[b_off + model.p_cls[p0]] } else { 0.0 };
                        by_p[p0].push((1, c0 + tr_c + bc, b_idx));
                    } else if st == 2 * m {
                        by_p[0].push((st_u, c0, b_idx));
                    } else if st % 2 == 1 {
                        let i = st / 2;
                        let cur_p = seq[i];
                        let h_i = lm_after[i];
                        if i + 1 < m {
                            let nxt_p = seq[i + 1];
                            let phones_left = m - (i + 1);
                            if rem >= phones_left {
                                let tr_c = flags.lm_w * model.lm.cost(h_i, nxt_p, *use_lm5);
                                let bc = if use_b {
                                    flags.bound_w * bound_nll[b_off + model.p_cls[cur_p] * N_CLASSES + model.p_cls[nxt_p]]
                                } else {
                                    0.0
                                };
                                by_p[nxt_p].push(((2 * (i + 1) + 1) as u32, c0 + tr_c + bc, b_idx));
                            }
                            if rem > phones_left {
                                let tr_s = flags.lm_w * model.lm.cost(h_i, 0, *use_lm5);
                                let bc_s = if use_b {
                                    flags.bound_w * bound_nll[b_off + model.p_cls[cur_p] * N_CLASSES]
                                } else {
                                    0.0
                                };
                                by_p[0].push(((2 * (i + 1)) as u32, c0 + tr_s + bc_s, b_idx));
                            }
                        } else {
                            by_p[0].push(((2 * m) as u32, c0, b_idx));
                        }
                    } else {
                        let i_next = st / 2;
                        let nxt_p = seq[i_next];
                        let phones_left = m - i_next;
                        if rem > phones_left {
                            by_p[0].push((st_u, c0, b_idx));
                        }
                        if rem >= phones_left {
                            let tr_c = flags.lm_w * model.lm.cost(0, nxt_p, *use_lm5);
                            let bc = if use_b {
                                flags.bound_w * bound_nll[b_off + model.p_cls[nxt_p]]
                            } else {
                                0.0
                            };
                            by_p[nxt_p].push(((2 * i_next + 1) as u32, c0 + tr_c + bc, b_idx));
                        }
                    }
                }

                for (p, mut raw) in by_p.into_iter().enumerate() {
                    if raw.is_empty() { continue; }
                    raw.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.total_cmp(&b.1)).then_with(|| a.2.cmp(&b.2)));
                    let mut dedup: Vec<(u32, f64, usize)> = Vec::with_capacity(raw.len());
                    let mut last_ns = u32::MAX;
                    for it in raw {
                        if it.0 != last_ns {
                            dedup.push(it);
                            last_ns = it.0;
                        }
                    }
                    dedup.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
                    out_exp.push((p, dedup));
                }
            }
        }
    }
}

fn run_semimarkov_dp(
    model: &Mimi22Model,
    graph: &PhoneGraph<'_>,
    pref: &[f64],
    bound_nll: &[f64],
    t_len: usize,
    flags: DecodeFlags,
    override_beam: Option<usize>,
) -> (Vec<String>, Vec<(String, usize, usize)>, &'static str) {
    let p_cnt = model.vocab.len();
    let s_cnt = p_cnt * 3;
    let max_d_all = graph.max_d_all();
    let mut dur_cost = vec![0.0; p_cnt * (max_d_all + 1)];
    for pi in 0..p_cnt {
        for d in 1..=max_d_all {
            let z = ((d as f64).ln() - model.dur_mu[pi]) / model.dur_sd[pi];
            dur_cost[pi * (max_d_all + 1) + d] = flags.dur_w * (0.5 * z * z + model.dur_sd[pi].ln());
        }
    }

    let ring = max_d_all + 2;
    let beam_lim = override_beam.unwrap_or_else(|| graph.beam_size());
    let keep_sil = graph.keep_sil_in_beam();
    let max_st = graph.max_state_id();
    let mut slot_gen = vec![0u32; max_st];
    let mut slot_pos = vec![0usize; max_st];

    let mut buckets: Vec<Vec<(u32, f64, i32, i32, u8)>> = (0..ring).map(|_| Vec::new()).collect();
    let mut beams: Vec<Vec<(u32, f64, i32, i32, u8)>> = vec![Vec::new(); t_len + 1];
    beams[0].push((0, 0.0, -1, -1, 0));

    let mut expansions: Vec<(usize, Vec<(u32, f64, usize)>)> = Vec::with_capacity(p_cnt);

    for t0 in 0..t_len {
        if t0 > 0 {
            let bkt = &mut buckets[t0 % ring];
            if !bkt.is_empty() {
                // Bit-exact O(N) generation-stamped recombination by state ID
                let g = t0 as u32;
                let mut dedup: Vec<(u32, f64, i32, i32, u8)> = Vec::with_capacity(256);
                let mut sil_item: Option<(u32, f64, i32, i32, u8)> = None;
                for &item in bkt.iter() {
                    let s = item.0 as usize;
                    if slot_gen[s] != g {
                        slot_gen[s] = g;
                        slot_pos[s] = dedup.len();
                        dedup.push(item);
                    } else {
                        let cur = &mut dedup[slot_pos[s]];
                        let better = match item.1.total_cmp(&cur.1) {
                            std::cmp::Ordering::Less => true,
                            std::cmp::Ordering::Equal => (item.2, item.3) < (cur.2, cur.3),
                            std::cmp::Ordering::Greater => false,
                        };
                        if better {
                            *cur = item;
                        }
                    }
                }
                if slot_gen[0] == g {
                    sil_item = Some(dedup[slot_pos[0]]);
                }
                if beam_lim > 0 && dedup.len() > beam_lim {
                    dedup.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
                    dedup.truncate(beam_lim);
                    if keep_sil {
                        if let Some(si) = sil_item {
                            if !dedup.iter().any(|x| x.0 == 0) {
                                if let Some(last) = dedup.last_mut() {
                                    *last = si;
                                }
                            }
                        }
                    }
                } else {
                    dedup.sort_by(|a, b| a.0.cmp(&b.0));
                }
                beams[t0] = dedup;
                bkt.clear();
            }
        }

        if beams[t0].is_empty() {
            continue;
        }
        graph.expand_frame(t0, t_len, &beams[t0], bound_nll, flags, &mut expansions);
        for (p, entries) in &expansions {
            let p = *p;
            let (lo_d, hi_d_raw) = graph.dur_bounds(p);
            let hi_d = hi_d_raw.min(t_len - t0);
            if hi_d < lo_d { continue; }
            let s0 = p * 3;
            let dc_base = p * (max_d_all + 1);
            for d in lo_d..=hi_d {
                let t1 = t0 + d;
                let ac = if p == 0 || d == 1 {
                    pref[t1 * s_cnt + s0 + 1] - pref[t0 * s_cnt + s0 + 1]
                } else if d >= 3 {
                    let c1 = t0 + d / 3;
                    let c2 = t0 + (2 * d) / 3;
                    (pref[c1 * s_cnt + s0] - pref[t0 * s_cnt + s0])
                        + (pref[c2 * s_cnt + s0 + 1] - pref[c1 * s_cnt + s0 + 1])
                        + (pref[t1 * s_cnt + s0 + 2] - pref[c2 * s_cnt + s0 + 2])
                } else {
                    (pref[(t0 + 1) * s_cnt + s0] - pref[t0 * s_cnt + s0])
                        + (pref[t1 * s_cnt + s0 + 2] - pref[(t0 + 1) * s_cnt + s0 + 2])
                };
                let seg_add = ac + dur_cost[dc_base + d];
                let dst = &mut buckets[t1 % ring];
                for &(nh, ec, b_idx) in entries {
                    dst.push((nh, ec + seg_add, t0 as i32, b_idx as i32, p as u8));
                }
            }
        }
    }

    let mut end_cands: Vec<(u32, f64, i32, i32, u8)> = buckets[t_len % ring]
        .iter()
        .copied()
        .filter(|x| graph.is_final(x.0))
        .collect();
    if end_cands.is_empty() {
        return (Vec::new(), Vec::new(), "dp_fail");
    }
    end_cands.sort_by(|a, b| {
        a.1.total_cmp(&b.1)
            .then_with(|| a.0.cmp(&b.0))
            .then_with(|| a.2.cmp(&b.2))
            .then_with(|| a.3.cmp(&b.3))
    });
    let (_, _, mut pt, mut pidx, mut ep) = end_cands[0];
    let mut raw_segs: Vec<(String, usize, usize)> = Vec::new();
    let mut ct = t_len;
    while ct > 0 {
        let pt_u = pt as usize;
        raw_segs.push((model.vocab[ep as usize].clone(), pt_u, ct));
        ct = pt_u;
        if ct == 0 { break; }
        let prev = beams[ct][pidx as usize];
        pt = prev.2;
        pidx = prev.3;
        ep = prev.4;
    }
    raw_segs.reverse();

    let mut segs: Vec<(String, usize, usize)> = Vec::with_capacity(raw_segs.len());
    for (sym, a, b) in raw_segs {
        if let Some(last) = segs.last_mut() {
            if last.0 == "sil" && sym == "sil" && last.2 == a {
                last.2 = b;
                continue;
            }
        }
        segs.push((sym, a, b));
    }
    let phones: Vec<String> = segs.iter().filter(|(s, _, _)| s != "sil").map(|(s, _, _)| s.clone()).collect();
    (phones, segs, "ok")
}

fn decode_wav(
    model: &Mimi22Model,
    dsp: &DspTables,
    x16: &[f64],
    flags: DecodeFlags,
    align_seq: Option<&[usize]>,
) -> (Vec<String>, Vec<(String, usize, usize)>, &'static str, f64) {
    let is_align = align_seq.is_some();
    let mut x = x16.to_vec();
    if x.len() < FRAME_LEN {
        x.resize(FRAME_LEN, 0.0);
    }
    let t_len = 1 + (x.len() - FRAME_LEN) / HOP_LEN;
    if t_len < 4 {
        return (Vec::new(), Vec::new(), if is_align { "align_fail" } else { "reject_nonspeech" }, 1.0);
    }

    let mut mel = vec![[0.0; N_MELS]; t_len];
    let mut mel_comb = vec![[0.0; N_MELS]; t_len];
    let mut log_rms = vec![0.0; t_len];
    let mut harm = vec![0.0; t_len];
    let mut zcr = vec![0.0; t_len];
    let mut flux = vec![0.0; t_len];
    let mut burst = vec![0.0; t_len];

    let mut re512 = [0.0; N_FFT];
    let mut im512 = [0.0; N_FFT];
    let mut re1024 = [0.0; 1024];
    let mut im1024 = [0.0; 1024];
    let mut pwr = [0.0; N_BINS];
    let mut wc = [0.0; N_BINS];
    let mut prev_mel = [0.0; N_MELS];
    let mut prev2_mel = [0.0; N_MELS];

    for t in 0..t_len {
        let s = t * HOP_LEN;
        let raw = &x[s..s + FRAME_LEN];
        let mut sq = 0.0;
        let mut mean_r = 0.0;
        let mut zc = 0usize;
        for i in 0..FRAME_LEN {
            sq += raw[i] * raw[i];
            mean_r += raw[i];
            if i > 0 && (raw[i] * raw[i - 1]) < 0.0 {
                zc += 1;
            }
        }
        mean_r /= FRAME_LEN as f64;
        log_rms[t] = ((sq / (FRAME_LEN as f64) + 1e-12).sqrt() + 1e-7).ln();
        zcr[t] = (zc as f64) / ((FRAME_LEN - 1) as f64);

        let mut e0 = 0.0;
        for i in 0..FRAME_LEN {
            let v = raw[i] - mean_r;
            re1024[i] = v;
            im1024[i] = 0.0;
            e0 += v * v;
        }
        for i in FRAME_LEN..1024 {
            re1024[i] = 0.0;
            im1024[i] = 0.0;
        }
        let mut f0_val = 0.0;
        if e0 >= 1e-9 {
            fft_radix2(&mut re1024, &mut im1024, false);
            for i in 0..1024 {
                let p = re1024[i] * re1024[i] + im1024[i] * im1024[i];
                re1024[i] = p;
                im1024[i] = 0.0;
            }
            fft_radix2(&mut re1024, &mut im1024, true);
            let ac0 = re1024[0];
            if ac0 > 1e-12 {
                let mut norm_ac = [0.0; 169];
                let mut best_i = 0usize;
                let mut best_v = f64::NEG_INFINITY;
                for i in 0..169 {
                    let lag = 32 + i;
                    let taper = (1.0 - (lag as f64) / (FRAME_LEN as f64)).max(0.5);
                    let nv = re1024[lag] / (ac0 * taper);
                    norm_ac[i] = nv;
                    if nv > best_v {
                        best_v = nv;
                        best_i = i;
                    }
                }
                let peak = best_v.clamp(0.0, 1.0);
                harm[t] = peak;
                let mut lag_f = 32.0 + (best_i as f64);
                if best_i > 0 && best_i + 1 < 169 {
                    let (yl, yc, yr) = (norm_ac[best_i - 1], norm_ac[best_i], norm_ac[best_i + 1]);
                    let denom = yl - 2.0 * yc + yr;
                    if denom.abs() > 1e-9 {
                        lag_f += (0.5 * (yl - yr) / denom).clamp(-0.5, 0.5);
                    }
                }
                if peak >= 0.25 {
                    f0_val = (SR as f64) / lag_f;
                }
            }
        }

        re512[0] = raw[0] * dsp.hann[0];
        im512[0] = 0.0;
        for i in 1..FRAME_LEN {
            re512[i] = (raw[i] - PRE_EMPH * raw[i - 1]) * dsp.hann[i];
            im512[i] = 0.0;
        }
        for i in FRAME_LEN..N_FFT {
            re512[i] = 0.0;
            im512[i] = 0.0;
        }
        fft_radix2(&mut re512, &mut im512, false);
        for b in 0..N_BINS {
            pwr[b] = (re512[b] * re512[b] + im512[b] * im512[b]) / (N_FFT as f64);
        }
        for m in 0..N_MELS {
            let mut acc = 0.0;
            let row = &dsp.mel_bank[m];
            for b in 0..N_BINS {
                acc += row[b] * pwr[b];
            }
            mel[t][m] = (acc + 1e-10).ln();
        }
        if harm[t] >= 0.32 && f0_val >= 75.0 && f0_val <= 520.0 {
            let half_bw = (0.24 * f0_val).max(32.0);
            for b in 0..N_BINS {
                let fb = dsp.bin_freqs[b];
                let k_near = (fb / f0_val).round().max(1.0);
                let dist = (fb - k_near * f0_val).abs();
                wc[b] = if dist < half_bw {
                    0.05 + 0.95 * 0.5 * (1.0 + (PI * dist / half_bw).cos())
                } else {
                    0.05
                };
            }
            for m in 0..N_MELS {
                let row = &dsp.mel_bank[m];
                let (mut num, mut den) = (0.0, 0.0);
                for b in 0..N_BINS {
                    let rw = row[b] * wc[b];
                    num += rw * pwr[b];
                    den += rw;
                }
                mel_comb[t][m] = (num / den.max(0.05) + 1e-10).ln();
            }
        } else {
            mel_comb[t] = mel[t];
        }

        if t > 0 {
            let mut fl = 0.0;
            for m in 0..N_MELS {
                let d = mel[t][m] - prev_mel[m];
                if d > 0.0 { fl += d; }
            }
            flux[t] = fl / (N_MELS as f64);
            let mut br = 0.0;
            for m in 12..N_MELS {
                let base_hi = if t > 1 { prev_mel[m].min(prev2_mel[m]) } else { prev_mel[m] };
                let d = mel[t][m] - base_hi;
                if d > 0.0 { br += d; }
            }
            burst[t] = br / 12.0;
        }
        prev2_mel = prev_mel;
        prev_mel = mel[t];
    }

    // 1. Unified Continuous Physical Speech-Presence Field (zero SNR cliffs, zero binary mask patches)
    let rms_peak = log_rms.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let max_rms = rms_peak.exp();
    let noise_floor = track_noise_floor(&mel, 80, 10, 15.0);
    let mut snr_log = vec![[0.0; N_MELS]; t_len];
    let mut snr_mid = vec![0.0; t_len];
    let mut snr_hi = vec![0.0; t_len];
    let mut band_conc = vec![0.0; t_len];
    for t in 0..t_len {
        let mut mx = f64::NEG_INFINITY;
        for b in 0..N_MELS {
            snr_log[t][b] = (mel[t][b] - noise_floor[t][b]).max(0.0);
            if mel[t][b] > mx { mx = mel[t][b]; }
        }
        let (mut lp_sum, mut lp_max) = (0.0, 0.0);
        for b in 0..N_MELS {
            let lp = (mel[t][b] - mx).exp();
            lp_sum += lp;
            if lp > lp_max { lp_max = lp; }
        }
        band_conc[t] = lp_max / (lp_sum + 1e-12);
        snr_mid[t] = snr_log[t][2..18].iter().sum::<f64>() / 16.0;
        snr_hi[t] = snr_log[t][14..24].iter().sum::<f64>() / 10.0;
    }

    let mut v_raw = vec![0.0; t_len];
    for t in 0..t_len {
        v_raw[t] = sigmoid(4.0 * (log_rms[t] - (rms_peak - 4.2)))
            * sigmoid(12.0 * (harm[t] - 0.44))
            * sigmoid(15.0 * (0.68 - band_conc[t]))
            * sigmoid(5.0 * (snr_mid[t] - 0.85));
    }
    let k7 = [1.0 / 7.0; 7];
    let v_coh = conv_zero_pad_1d(&v_raw, &k7);
    let mut v_core = vec![0.0; t_len];
    let mut w_sum = 0.0;
    for t in 0..t_len {
        v_core[t] = v_raw[t] * sigmoid(14.0 * (v_coh[t] - 0.35));
        w_sum += v_core[t];
    }

    let (spec_var, mean_snr) = if w_sum > 1e-6 {
        let mut mu_c = [0.0; 16];
        let mut ms = 0.0;
        let mut cm = vec![[0.0; 16]; t_len];
        for t in 0..t_len {
            let wn = v_core[t] / w_sum;
            ms += wn * snr_mid[t];
            let m = mel[t][2..18].iter().sum::<f64>() / 16.0;
            for b in 0..16 {
                cm[t][b] = mel[t][2 + b] - m;
                mu_c[b] += wn * cm[t][b];
            }
        }
        let mut sv = 0.0;
        for b in 0..16 {
            let mut var = 0.0;
            for t in 0..t_len {
                let d = cm[t][b] - mu_c[b];
                var += (v_core[t] / w_sum) * d * d;
            }
            sv += var.max(0.0).sqrt();
        }
        (sv / 16.0, ms)
    } else {
        (0.0, 0.0)
    };

    let est_snr_db = mean_snr * 4.343;
    let p_utt = if !flags.use_noise {
        if max_rms >= 1.5e-3 { 1.0 } else { 0.0 }
    } else {
        sigmoid(2.0 * (w_sum - 3.5))
            * sigmoid(22.0 * (spec_var - 0.72))
            * sigmoid(8.0 * (mean_snr - 1.00))
            * sigmoid(8.0 * (max_rms.max(1e-9).ln() - (1.5e-3_f64).ln()))
    };

    if !is_align && p_utt < PUTT_FAST_REJECT {
        return (Vec::new(), Vec::new(), "reject_nonspeech", 1.0);
    }

    let mut ev = vec![0.0; t_len];
    for t in 0..t_len {
        let rms_s = sigmoid(4.0 * (log_rms[t] - (rms_peak - 4.2)));
        let v_soft = rms_s
            * sigmoid(10.0 * (harm[t] - 0.32))
            * sigmoid(12.0 * (0.72 - band_conc[t]))
            * sigmoid(5.0 * (snr_mid[t] - 0.55));
        let aper = rms_s
            * sigmoid(6.0 * (snr_hi[t] - 1.0))
            * (1.0 - (1.0 - sigmoid(10.0 * (zcr[t] - 0.22))) * (1.0 - sigmoid(6.0 * (burst[t] - 0.50))));
        ev[t] = v_core[t] + 0.55 * v_soft + 0.45 * aper;
    }
    let env = conv_zero_pad_1d(&ev, &dsp.motion_kernel);
    let mut p_sp = vec![0.0; t_len];
    let mut mel_clean = mel.clone();
    if !flags.use_noise {
        for t in 0..t_len {
            p_sp[t] = sigmoid(4.0 * (log_rms[t] - (rms_peak - 3.5)));
        }
    } else {
        for t in 0..t_len {
            p_sp[t] = p_utt * (1.0 - (-16.0 * env[t]).exp());
        }
        // 2. Continuous FS01 Periodic/Aperiodic Wiener + Harmonic-Comb Cleaner (zero SNR cliffs)
        let noise_w = sigmoid((18.0 - est_snr_db) / 4.0);
        let mut mel_base = mel.clone();
        if flags.use_comb {
            for t in 0..t_len {
                let cw = 0.65 * noise_w * sigmoid(10.0 * (harm[t] - 0.44));
                for b in 0..N_MELS {
                    mel_base[t][b] = (1.0 - cw) * mel[t][b] + cw * mel_comb[t][b];
                }
            }
        }
        let fast_floor = track_noise_floor(&mel_base, 15, 5, 20.0);
        let mut snr_eff = snr_log.clone();
        for t in 0..t_len {
            for b in 12..N_MELS {
                let fhi = (mel_base[t][b] - fast_floor[t][b]).max(0.0);
                if fhi > snr_eff[t][b] { snr_eff[t][b] = fhi; }
            }
        }
        let mut snr_s = snr_eff.clone();
        if t_len > 2 {
            for t in 1..(t_len - 1) {
                for b in 0..N_MELS {
                    snr_s[t][b] = 0.25 * snr_eff[t - 1][b] + 0.50 * snr_eff[t][b] + 0.25 * snr_eff[t + 1][b];
                }
            }
        }
        let sub_strength = 0.72 * noise_w;
        for t in 0..t_len {
            let aper_b = sigmoid(10.0 * (burst[t] - 0.45)) * sigmoid(10.0 * (0.40 - harm[t]));
            let hi_prot = 1.0 - 0.45 * aper_b;
            for b in 0..N_MELS {
                let pr = if b >= 12 { hi_prot } else { 1.0 };
                let g = 1.0 - sub_strength * (-snr_s[t][b]).exp() * pr;
                mel_clean[t][b] = mel_base[t][b] + g.ln();
            }
        }
    }

    // 3. Continuous `v_core`-weighted 1-Pass Blind VesselOp^-1 (zero discontinuous dead-zones)
    let v_idx: Vec<usize> = (0..t_len).filter(|&t| v_core[t] >= 0.05).collect();
    let (mel_canon, best_lam) = if !flags.use_vessel || v_idx.len() < 4 {
        let sp_sum: f64 = p_sp.iter().sum();
        let use_w = sp_sum >= 4.0;
        let denom = if use_w { sp_sum } else { t_len as f64 };
        let mut c0 = 0.0;
        for t in 0..t_len {
            let wt = if use_w { p_sp[t] } else { 1.0 };
            for b in 0..N_MELS { c0 += wt * mel_clean[t][b]; }
        }
        c0 /= denom * (N_MELS as f64);
        let mut out = mel_clean.clone();
        for t in 0..t_len { for b in 0..N_MELS { out[t][b] -= c0; } }
        (out, 1.0)
    } else {
        let mut w_vsum = 0.0;
        let mut vm = Vec::with_capacity(v_idx.len());
        for &t in &v_idx {
            w_vsum += v_core[t];
            vm.push(mel_clean[t]);
        }
        let wn: Vec<f64> = v_idx.iter().map(|&t| v_core[t] / w_vsum).collect();
        let mut band_w = [1.0; N_MELS];
        for b in 2..18 { band_w[b] = 1.6; }
        let mut w_tot = [0.0; N_MELS];
        for b in 0..N_MELS { w_tot[b] = band_w[b] / (model.canon_std[b] * model.canon_std[b] + 0.5); }

        let (mut best_sc, mut best_l, mut best_a) = (f64::INFINITY, 1.0, 0.0);
        for li in 0..27 {
            let lam = 0.80 + (li as f64) * 0.02;
            let wv = warp_mel(&vm, lam, &dsp.mel_hz);
            let mut mu_u = [0.0; N_MELS];
            let mut cent = vec![[0.0; N_MELS]; vm.len()];
            for i in 0..vm.len() {
                let m = wv[i].iter().sum::<f64>() / (N_MELS as f64);
                for b in 0..N_MELS {
                    cent[i][b] = wv[i][b] - m;
                    mu_u[b] += wn[i] * cent[i][b];
                }
            }
            let mut std_u = [0.0; N_MELS];
            for b in 0..N_MELS {
                let mut v = 0.0;
                for i in 0..vm.len() {
                    let d = cent[i][b] - mu_u[b];
                    v += wn[i] * d * d;
                }
                std_u[b] = v.max(0.0).sqrt().max(0.25);
            }
            let mut dot = 0.0;
            for b in 0..N_MELS { dot += (mu_u[b] - model.canon_mu[b]) * dsp.tilt_basis[b]; }
            let alpha = (dot / dsp.tilt_norm2).clamp(-2.2, 2.2);
            let mut diff = [0.0; N_MELS];
            let mut dm = 0.0;
            for b in 0..N_MELS {
                diff[b] = (mu_u[b] - model.canon_mu[b]) - alpha * dsp.tilt_basis[b];
                dm += diff[b];
            }
            dm /= N_MELS as f64;
            let (mut mc, mut vc) = (0.0, 0.0);
            for b in 0..N_MELS {
                let da = diff[b] - dm;
                mc += w_tot[b] * da * da;
                let lr = (std_u[b] / model.canon_std[b]).ln();
                vc += band_w[b] * lr * lr;
            }
            let sc = mc / (N_MELS as f64) + 0.50 * vc / (N_MELS as f64) + 0.55 * (lam - 1.0) * (lam - 1.0);
            if sc < best_sc {
                best_sc = sc;
                best_l = lam;
                best_a = alpha;
            }
        }

        let mut warped = warp_mel(&mel_clean, best_l, &dsp.mel_hz);
        let mut c0 = 0.0;
        for (i, &t) in v_idx.iter().enumerate() {
            for b in 0..N_MELS { c0 += wn[i] * warped[t][b]; }
        }
        c0 /= N_MELS as f64;
        for t in 0..t_len {
            for b in 0..N_MELS {
                warped[t][b] = warped[t][b] - c0 - best_a * dsp.tilt_basis[b];
            }
        }
        let mut cav = [0.0; N_MELS];
        for (i, &t) in v_idx.iter().enumerate() {
            let m = warped[t].iter().sum::<f64>() / (N_MELS as f64);
            for b in 0..N_MELS { cav[b] += wn[i] * (warped[t][b] - m); }
        }
        let mut post_dist = 0.0;
        for b in 0..N_MELS {
            cav[b] -= model.canon_mu[b];
            post_dist += w_tot[b] * cav[b] * cav[b];
        }
        post_dist /= N_MELS as f64;
        let shrink = 0.55 * (w_vsum / (w_vsum + 30.0)) * (post_dist / (post_dist + 0.06));
        for t in 0..t_len {
            for b in 0..N_MELS { warped[t][b] -= shrink * cav[b]; }
        }
        (warped, best_l)
    };

    // 4. Continuous `p_sp`-weighted CMVN DCT-16 + 120 ms Motion DCT-16 + Physics (44 dims)
    let mut cep = vec![[0.0; N_CEP]; t_len];
    for t in 0..t_len {
        for k in 0..N_CEP {
            let mut s = 0.0;
            for b in 0..N_MELS { s += mel_canon[t][b] * dsp.dct[k][b]; }
            cep[t][k] = s;
        }
    }
    let sp_sum: f64 = p_sp.iter().sum();
    let w_cmvn: Vec<f64> = if sp_sum >= 4.0 { p_sp.clone() } else { vec![1.0; t_len] };
    let w_tot_c: f64 = w_cmvn.iter().sum();
    let mut cep_mu = [0.0; N_CEP];
    for t in 0..t_len {
        let wn = w_cmvn[t] / w_tot_c;
        for k in 0..N_CEP { cep_mu[k] += wn * cep[t][k]; }
    }
    let mut cep_sd = [0.0; N_CEP];
    for t in 0..t_len {
        let wn = w_cmvn[t] / w_tot_c;
        for k in 0..N_CEP {
            let d = cep[t][k] - cep_mu[k];
            cep_sd[k] += wn * d * d;
        }
    }
    for k in 0..N_CEP {
        cep_sd[k] = cep_sd[k].max(0.0).sqrt().max(CMVN_STD_FLOOR);
    }
    let mut cep_cmvn = vec![[0.0; N_CEP]; t_len];
    for t in 0..t_len {
        for k in 0..N_CEP {
            cep_cmvn[t][k] = ((cep[t][k] - cep_mu[k]) / cep_sd[k]).clamp(-5.0, 5.0);
        }
    }

    let mut mel_bg = vec![[0.0; N_MELS]; t_len];
    for t in 0..t_len {
        for wi in 0..(2 * MOTION_RADIUS + 1) {
            let wk = dsp.motion_kernel[wi];
            let idx = (t as isize + wi as isize - MOTION_RADIUS as isize).clamp(0, (t_len - 1) as isize) as usize;
            for b in 0..N_MELS { mel_bg[t][b] += wk * mel_canon[idx][b]; }
        }
    }
    let mut motion_cep = vec![[0.0; N_CEP]; t_len];
    for t in 0..t_len {
        let mut diff = [0.0; N_MELS];
        for b in 0..N_MELS { diff[b] = (mel_canon[t][b] - mel_bg[t][b]) * 0.5; }
        for k in 0..N_CEP {
            let mut s = 0.0;
            for b in 0..N_MELS { s += diff[b] * dsp.dct[k][b]; }
            motion_cep[t][k] = s.clamp(-5.0, 5.0);
        }
    }

    let rms_ref = weighted_percentile(&log_rms, &w_cmvn, 95.0);
    let mut rel_rms = vec![0.0; t_len];
    let mut d_rms = vec![0.0; t_len];
    let mut zcr4 = vec![0.0; t_len];
    let mut c0_col = vec![0.0; t_len];
    let mut c1_col = vec![0.0; t_len];
    let mut c2_col = vec![0.0; t_len];
    for t in 0..t_len {
        rel_rms[t] = ((log_rms[t] - rms_ref) / 2.5).clamp(-4.0, 2.0);
        zcr4[t] = zcr[t] * 4.0;
        c0_col[t] = cep_cmvn[t][0];
        c1_col[t] = cep_cmvn[t][1];
        c2_col[t] = cep_cmvn[t][2];
    }
    if t_len > 2 {
        for t in 1..(t_len - 1) {
            d_rms[t] = ((log_rms[t + 1] - log_rms[t - 1]) * 0.5).clamp(-3.0, 3.0);
        }
    }
    let d_rel_rms = delta_1d(&rel_rms);
    let d_harm = delta_1d(&harm);
    let d_zcr4 = delta_1d(&zcr4);
    let d_c0 = delta_1d(&c0_col);
    let d_c1 = delta_1d(&c1_col);
    let d_c2 = delta_1d(&c2_col);

    let mut feats_44 = vec![[0.0f32; C_FRAME]; t_len];
    for t in 0..t_len {
        for k in 0..N_CEP {
            feats_44[t][k] = cep_cmvn[t][k] as f32;
            feats_44[t][16 + k] = motion_cep[t][k] as f32;
        }
        feats_44[t][32] = rel_rms[t] as f32;
        feats_44[t][33] = d_rms[t] as f32;
        feats_44[t][34] = harm[t] as f32;
        feats_44[t][35] = zcr4[t] as f32;
        feats_44[t][36] = flux[t].clamp(0.0, 4.0) as f32;
        feats_44[t][37] = burst[t].clamp(0.0, 4.0) as f32;
        feats_44[t][38] = d_rel_rms[t].clamp(-3.0, 3.0) as f32;
        feats_44[t][39] = d_harm[t].clamp(-2.0, 2.0) as f32;
        feats_44[t][40] = d_zcr4[t].clamp(-3.0, 3.0) as f32;
        feats_44[t][41] = d_c0[t].clamp(-3.0, 3.0) as f32;
        feats_44[t][42] = d_c1[t].clamp(-3.0, 3.0) as f32;
        feats_44[t][43] = d_c2[t].clamp(-3.0, 3.0) as f32;
    }

    // 5. Score ±120 ms Context-Aware LDA -> Explicit Degree-2 Quadratic Classifiers
    //    + ONE Continuous Marginalized Log-Likelihood Equation (zero SNR cliffs, zero +25 walls)
    let p_cnt = model.vocab.len();
    let s_cnt = p_cnt * 3;
    let cc = N_CLASSES * N_CLASSES;
    let mut pref = vec![0.0f64; (t_len + 1) * s_cnt];
    let mut bound_nll = vec![0.0f64; if flags.use_bound { t_len * cc } else { 0 }];

    let mut win_buf = [0.0f32; WIN_DIM];
    let mut z_buf = [0.0f32; LDA_DIM];
    let mut h_buf = [0.0f32; QUAD_DIM];
    let mut phase_logits = vec![0.0f64; s_cnt];
    let mut phone_logits = vec![0.0f64; p_cnt];
    let mut bound_logits = vec![0.0f64; cc];

    let apply_sp_prior = flags.use_noise && !is_align;

    for t in 0..t_len {
        for (oi, &off) in OFFSETS.iter().enumerate() {
            let idx = (t as isize + off).clamp(0, (t_len - 1) as isize) as usize;
            let base = oi * C_FRAME;
            for c in 0..C_FRAME {
                win_buf[base + c] = feats_44[idx][c] - model.center[base + c];
            }
        }
        for d in 0..LDA_DIM {
            let col = &model.a_t[d * WIN_DIM..(d + 1) * WIN_DIM];
            z_buf[d] = dot_f32(&win_buf, col).clamp(-QUAD_CLIP, QUAD_CLIP);
        }
        h_buf[0] = 3.0;
        for d in 0..LDA_DIM { h_buf[1 + d] = z_buf[d]; }
        let mut q_idx = 1 + LDA_DIM;
        for i in 0..QUAD_ORDER {
            let zi = z_buf[i];
            for j in i..QUAD_ORDER {
                let diag = if i == j { 1.0f32 } else { 0.0f32 };
                h_buf[q_idx] = (zi * z_buf[j] - diag) * QUAD_SCALE;
                q_idx += 1;
            }
        }

        let mut mx_s = f64::NEG_INFINITY;
        for s in 0..s_cnt {
            let col = &model.w_phase_t[s * QUAD_DIM..(s + 1) * QUAD_DIM];
            let v = (dot_f32(&h_buf, col) as f64) + model.lp_phase[s];
            phase_logits[s] = v;
            if v > mx_s { mx_s = v; }
        }
        let mut sum_s = 0.0;
        for s in 0..s_cnt { sum_s += (phase_logits[s] - mx_s).exp(); }
        let lse_s = mx_s + sum_s.ln();

        let mut mx_p = f64::NEG_INFINITY;
        for p in 0..p_cnt {
            let col = &model.w_phone_t[p * QUAD_DIM..(p + 1) * QUAD_DIM];
            let v = (dot_f32(&h_buf, col) as f64) + model.lp_phone[p];
            phone_logits[p] = v;
            if v > mx_p { mx_p = v; }
        }
        let mut sum_p = 0.0;
        for p in 0..p_cnt { sum_p += (phone_logits[p] - mx_p).exp(); }
        let lse_p = mx_p + sum_p.ln();

        let sp_nll = if apply_sp_prior {
            -SP_PRIOR_SCALE * (SP_EPS + (1.0 - SP_EPS) * p_sp[t].clamp(0.0, 1.0)).ln()
        } else {
            0.0
        };

        for p in 0..p_cnt {
            let nll_ph = -((phone_logits[p] - lse_p) - 0.20 * model.lp_phone[p]);
            for st in 0..3 {
                let s = p * 3 + st;
                let nll_st = -((phase_logits[s] - lse_s) - 0.20 * model.lp_phase[s]);
                let mut c = (0.60 * nll_st + 0.40 * nll_ph) * flags.ac_scale;
                if p > 0 { c += sp_nll; }
                pref[(t + 1) * s_cnt + s] = pref[t * s_cnt + s] + c;
            }
        }

        if flags.use_bound {
            let mut mx_b = f64::NEG_INFINITY;
            for b in 0..cc {
                let col = &model.w_bound_t[b * QUAD_DIM..(b + 1) * QUAD_DIM];
                let v = (dot_f32(&h_buf, col) as f64) + model.lp_bound[b];
                bound_logits[b] = v;
                if v > mx_b { mx_b = v; }
            }
            let mut sum_b = 0.0;
            for b in 0..cc { sum_b += (bound_logits[b] - mx_b).exp(); }
            let lse_b = mx_b + sum_b.ln();
            let mut mean_b = 0.0;
            for b in 0..cc {
                let nb = -(bound_logits[b] - lse_b);
                bound_logits[b] = nb;
                mean_b += nb;
            }
            mean_b /= cc as f64;
            for b in 0..cc {
                bound_nll[t * cc + b] = (bound_logits[b] - mean_b).clamp(-2.5, 2.5);
            }
        }
    }

    // 6. Execute SINGLE Unified Semi-Markov Graph DP Kernel (free decode OR forced align)
    let graph = match align_seq {
        Some(seq) => {
            if seq.is_empty() || t_len < seq.len() {
                return (Vec::new(), Vec::new(), "align_fail", best_lam);
            }
            PhoneGraph::new_align(model, seq, flags.use_lm5)
        }
        None => PhoneGraph::Lm5 { model, use_lm5: flags.use_lm5, beam_size: flags.beam_size },
    };
    let (mut phones, mut segs, mut guard) = run_semimarkov_dp(model, &graph, &pref, &bound_nll, t_len, flags, None);
    if is_align && guard == "dp_fail" {
        let exact = run_semimarkov_dp(model, &graph, &pref, &bound_nll, t_len, flags, Some(0));
        phones = exact.0;
        segs = exact.1;
        guard = exact.2;
    }
    (phones, segs, guard, best_lam)
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!(
            "usage: mimi22_rust <model.mimi22> [--segments] [--align-file=<tsv>] [--no-vessel] [--no-noise] [--no-comb] [--no-bound] [--no-lm5] [--beam=36] [--ac-scale=1.0] [--lm-w=2.2] [--dur-w=0.70] [--bound-w=0.50] [--phone-pen=-0.70] <wav1> ..."
        );
        std::process::exit(2);
    }
    let model = Mimi22Model::load(Path::new(&args[1])).unwrap_or_else(|e| {
        eprintln!("model load error: {e}");
        std::process::exit(1);
    });
    let dsp = DspTables::new();

    let mut flags = DecodeFlags {
        use_vessel: true,
        use_noise: true,
        use_comb: true,
        use_bound: true,
        use_lm5: true,
        beam_size: 36,
        ac_scale: 1.0,
        lm_w: 2.2,
        dur_w: 0.70,
        bound_w: 0.50,
        phone_pen: -0.70,
    };
    let mut emit_segments = false;
    let mut align_file: Option<String> = None;
    let mut wavs = Vec::new();

    for a in &args[2..] {
        if let Some(v) = a.strip_prefix("--beam=") {
            flags.beam_size = v.parse().unwrap_or(flags.beam_size);
        } else if let Some(v) = a.strip_prefix("--ac-scale=") {
            flags.ac_scale = v.parse().unwrap_or(flags.ac_scale);
        } else if let Some(v) = a.strip_prefix("--lm-w=") {
            flags.lm_w = v.parse().unwrap_or(flags.lm_w);
        } else if let Some(v) = a.strip_prefix("--dur-w=") {
            flags.dur_w = v.parse().unwrap_or(flags.dur_w);
        } else if let Some(v) = a.strip_prefix("--bound-w=") {
            flags.bound_w = v.parse().unwrap_or(flags.bound_w);
        } else if let Some(v) = a.strip_prefix("--phone-pen=") {
            flags.phone_pen = v.parse().unwrap_or(flags.phone_pen);
        } else if let Some(v) = a.strip_prefix("--align-file=") {
            align_file = Some(v.to_string());
            emit_segments = true;
        } else {
            match a.as_str() {
                "--segments" => emit_segments = true,
                "--no-vessel" => flags.use_vessel = false,
                "--no-noise" => flags.use_noise = false,
                "--no-comb" => flags.use_comb = false,
                "--no-bound" => flags.use_bound = false,
                "--no-lm5" => flags.use_lm5 = false,
                _ => wavs.push(a.clone()),
            }
        }
    }

    if let Some(af) = align_file {
        let content = fs::read_to_string(&af).unwrap_or_else(|e| {
            eprintln!("align-file error: {e}");
            std::process::exit(1);
        });
        for line in content.lines() {
            if line.trim().is_empty() { continue; }
            let mut parts = line.splitn(2, '\t');
            let wp = parts.next().unwrap_or("").trim();
            let ph_str = parts.next().unwrap_or("").trim();
            let mut seq = Vec::new();
            let mut missing = false;
            for tok in ph_str.split_whitespace() {
                let norm = match tok { "I" => "i", "U" => "u", x => x };
                if norm == "sil" || norm == "pau" || norm == "sp" || norm == "_" { continue; }
                if let Some(idx) = model.vocab.iter().position(|v| v == norm) {
                    seq.push(idx);
                } else {
                    missing = true;
                    break;
                }
            }
            if missing || seq.is_empty() {
                println!("{{\"guard\":\"oov_phone\",\"lambda\":1.000,\"segments\":[]}}");
                continue;
            }
            let x16 = match read_wav_16k(Path::new(wp)) {
                Ok(v) => v,
                Err(_) => {
                    println!("{{\"guard\":\"wav_err\",\"lambda\":1.000,\"segments\":[]}}");
                    continue;
                }
            };
            let (_, segs, guard, lam) = decode_wav(&model, &dsp, &x16, flags, Some(&seq));
            let s_json: Vec<String> = segs.iter().map(|(s, a, b)| format!("[\"{s}\",{a},{b}]")).collect();
            println!("{{\"guard\":\"{guard}\",\"lambda\":{lam:.3},\"segments\":[{}]}}", s_json.join(","));
        }
        return;
    }

    for w in &wavs {
        let t0 = Instant::now();
        let x16 = read_wav_16k(Path::new(w)).unwrap_or_else(|e| {
            eprintln!("wav error: {e}");
            std::process::exit(1);
        });
        let dur_ms = (x16.len() as f64) * 1000.0 / (SR as f64);
        let (phones, segs, guard, lam) = decode_wav(&model, &dsp, &x16, flags, None);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let p_json: Vec<String> = phones.iter().map(|s| format!("\"{s}\"")).collect();
        if emit_segments {
            let s_json: Vec<String> = segs.iter().map(|(s, a, b)| format!("[\"{s}\",{a},{b}]")).collect();
            println!(
                "{{\"guard\":\"{guard}\",\"lambda\":{lam:.3},\"dur_ms\":{dur_ms:.1},\"cpu_ms\":{ms:.2},\"phones\":[{}],\"segments\":[{}]}}",
                p_json.join(","),
                s_json.join(",")
            );
        } else {
            println!(
                "{{\"guard\":\"{guard}\",\"lambda\":{lam:.3},\"dur_ms\":{dur_ms:.1},\"cpu_ms\":{ms:.2},\"phones\":[{}]}}",
                p_json.join(",")
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn f16_roundtrip_normal_and_zero() {
        assert_eq!(f16_to_f64(0x0000), 0.0);
        assert!((f16_to_f64(0x3c00) - 1.0).abs() < 1e-12);
        assert!((f16_to_f64(0xbc00) + 1.0).abs() < 1e-12);
        assert!((f16_to_f64(0x4000) - 2.0).abs() < 1e-12);
    }

    #[test]
    fn motion_kernel_sums_to_one() {
        let dsp = DspTables::new();
        let s: f64 = dsp.motion_kernel.iter().sum();
        assert!((s - 1.0).abs() < 1e-12);
    }
}
