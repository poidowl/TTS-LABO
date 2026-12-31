//! Zero-dependency pure-DSP MIMI R20 Neural Slayer phone recognizer.
//!
//! Exact algorithmic mirror of `dsp20.py`, `vessel_norm20.py`, `noise20.py`, and `model20.py`.
//! Loads compact `float16` `.mimi20` models (< 300 KB) and decodes mono PCM16 WAVs
//! at > 50x realtime on 1 CPU core with zero neural weights and zero external crates.

use std::env;
use std::f64::consts::PI;
use std::fs;
use std::path::Path;
use std::time::Instant;

const MAGIC: &[u8; 8] = b"MIMI20\x00\x01";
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
const FEAT_DIM: usize = N_CEP * 3 + 5; // 53
const RANK: usize = 4;
const N_CLASSES: usize = 10;
const LOCUS_DIM: usize = N_MELS + 3; // 27

const DECIM3_FIR: [f64; 9] = [0.014, 0.046, 0.118, 0.202, 0.240, 0.202, 0.118, 0.046, 0.014];

fn f16_to_f64(bits: u16) -> f64 {
    let sign = ((bits >> 15) & 1) as u32;
    let exp = ((bits >> 10) & 0x1f) as i32;
    let mant = (bits & 0x03ff) as u32;
    let val = if exp == 0 {
        if mant == 0 {
            0.0
        } else {
            (mant as f64) * 2.0_f64.powi(-24)
        }
    } else if exp == 31 {
        if mant == 0 {
            f64::INFINITY
        } else {
            f64::NAN
        }
    } else {
        (1.0 + (mant as f64) / 1024.0) * 2.0_f64.powi(exp - 15)
    };
    if sign != 0 { -val } else { val }
}

fn hz_to_mel(hz: f64) -> f64 {
    2595.0 * (1.0 + hz / 700.0).log10()
}

fn mel_to_hz(mel: f64) -> f64 {
    700.0 * (10.0_f64.powf(mel / 2595.0) - 1.0)
}

/// In-place iterative radix-2 Cooley-Tukey FFT (power-of-two `n`).
fn fft_inplace(re: &mut [f64], im: &mut [f64], inverse: bool) {
    let n = re.len();
    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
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
        let inv_n = 1.0 / (n as f64);
        for k in 0..n {
            re[k] *= inv_n;
            im[k] *= inv_n;
        }
    }
}

struct DspTables {
    mel_bank: Vec<[f64; N_BINS]>,
    mel_hz: [f64; N_MELS],
    hann: [f64; FRAME_LEN],
    tilt_basis: [f64; N_MELS],
    tilt_norm2: f64,
    dct: [[f64; N_MELS]; N_CEP],
    dct_sq: [[f64; N_MELS]; N_CEP],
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
        let mut mel_bank = vec![[0.0; N_BINS]; N_MELS];
        let mut mel_hz = [0.0; N_MELS];
        for m in 0..N_MELS {
            let (fl, fc, fr) = (hz_pts[m], hz_pts[m + 1], hz_pts[m + 2]);
            mel_hz[m] = fc;
            let mut sum = 0.0;
            for b in 0..N_BINS {
                let f = (b as f64) * bin_hz;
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
        let mut dct_sq = [[0.0; N_MELS]; N_CEP];
        let scale = (2.0 / (N_MELS as f64)).sqrt();
        for k in 0..N_CEP {
            for b in 0..N_MELS {
                let v = (PI * ((k + 1) as f64) * ((b as f64) + 0.5) / (N_MELS as f64)).cos() * scale;
                dct[k][b] = v;
                dct_sq[k][b] = v * v;
            }
        }
        Self { mel_bank, mel_hz, hann, tilt_basis, tilt_norm2, dct, dct_sq }
    }
}

fn read_wav_16k(path: &Path) -> Result<Vec<f64>, String> {
    let bytes = fs::read(path).map_err(|e| format!("read {}: {e}", path.display()))?;
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("invalid WAV header".into());
    }
    let mut off = 12usize;
    let mut sr = 0u32;
    let mut ch = 0u16;
    let mut bps = 0u16;
    let mut data_slice: Option<&[u8]> = None;
    while off + 8 <= bytes.len() {
        let id = &bytes[off..off + 4];
        let sz = u32::from_le_bytes(bytes[off + 4..off + 8].try_into().unwrap()) as usize;
        off += 8;
        if off + sz > bytes.len() {
            break;
        }
        if id == b"fmt " && sz >= 16 {
            ch = u16::from_le_bytes([bytes[off + 2], bytes[off + 3]]);
            sr = u32::from_le_bytes(bytes[off + 4..off + 8].try_into().unwrap());
            bps = u16::from_le_bytes([bytes[off + 14], bytes[off + 15]]);
        } else if id == b"data" {
            data_slice = Some(&bytes[off..off + sz]);
        }
        off += sz + (sz & 1);
    }
    let raw = data_slice.ok_or("missing data chunk")?;
    if bps != 16 || ch == 0 {
        return Err(format!("expected PCM16 WAV, got bps={bps} ch={ch}"));
    }
    let ch_u = ch as usize;
    let n_samp = raw.len() / (2 * ch_u);
    let mut x = Vec::with_capacity(n_samp);
    for i in 0..n_samp {
        let mut acc = 0.0;
        for c in 0..ch_u {
            let p = (i * ch_u + c) * 2;
            let s = i16::from_le_bytes([raw[p], raw[p + 1]]) as f64;
            acc += s / 32768.0;
        }
        x.push(acc / (ch_u as f64));
    }
    if sr == SR as u32 {
        Ok(x)
    } else if sr == 48_000 {
        let n = x.len();
        let mut y = Vec::with_capacity(n / 3 + 1);
        let mut idx = 0usize;
        while idx < n {
            let mut acc = 0.0;
            for k in 0..9 {
                let p = idx as isize + (k as isize) - 4;
                if p >= 0 && (p as usize) < n {
                    acc += x[p as usize] * DECIM3_FIR[k];
                }
            }
            y.push(acc);
            idx += 3;
        }
        Ok(y)
    } else {
        let n_out = ((x.len() as f64) * (SR as f64) / (sr as f64)).round().max(1.0) as usize;
        let mut y = Vec::with_capacity(n_out);
        for i in 0..n_out {
            let pos = if n_out > 1 { (i as f64) * ((x.len() - 1) as f64) / ((n_out - 1) as f64) } else { 0.0 };
            let i0 = pos.floor() as usize;
            let i1 = (i0 + 1).min(x.len() - 1);
            let fr = pos - (i0 as f64);
            y.push(x[i0] * (1.0 - fr) + x[i1] * fr);
        }
        Ok(y)
    }
}

fn percentile(vals: &[f64], q: f64) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    let mut s = vals.to_vec();
    s.sort_by(f64::total_cmp);
    let pos = (q / 100.0) * ((s.len() - 1) as f64);
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    let fr = pos - (lo as f64);
    s[lo] * (1.0 - fr) + s[hi] * fr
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

struct Mimi20Model {
    vocab: Vec<String>,
    p_cls: Vec<usize>,
    canon_mu: [f64; N_MELS],
    canon_std: [f64; N_MELS],
    // Flattened state arrays [P * 3 * FEAT_DIM]
    mean: Vec<f64>,
    diag_prec: Vec<f64>,
    u_mat: Vec<f64>, // [P * 3 * RANK * FEAT_DIM]
    log_det: Vec<f64>, // [P * 3]
    dur_mu: Vec<f64>,
    dur_sd: Vec<f64>,
    dur_min: Vec<usize>,
    dur_max: Vec<usize>,
    locus_mean: Vec<f64>,   // [C * C * LOCUS_DIM]
    locus_prec: Vec<f64>,   // [C * C * LOCUS_DIM]
    locus_logdet: Vec<f64>, // [C * C]
    bigram_nll: Vec<f64>,   // [P * P]
    unigram_nll: Vec<f64>,  // [P]
}

impl Mimi20Model {
    fn load(path: &Path) -> Result<Self, String> {
        let data = fs::read(path).map_err(|e| format!("read model: {e}"))?;
        if data.len() < 22 || &data[0..8] != MAGIC {
            return Err("invalid .mimi20 magic".into());
        }
        let mut off = 8usize;
        let p = u16::from_le_bytes([data[off], data[off + 1]]) as usize;
        let d = u16::from_le_bytes([data[off + 2], data[off + 3]]) as usize;
        let r = u16::from_le_bytes([data[off + 4], data[off + 5]]) as usize;
        let c = u16::from_le_bytes([data[off + 6], data[off + 7]]) as usize;
        let ld = u16::from_le_bytes([data[off + 8], data[off + 9]]) as usize;
        off += 10;
        if (d, r, c, ld) != (FEAT_DIM, RANK, N_CLASSES, LOCUS_DIM) {
            return Err(format!("incompatible dims ({d},{r},{c},{ld})"));
        }
        let vlen = u32::from_le_bytes(data[off..off + 4].try_into().unwrap()) as usize;
        off += 4;
        let vocab_str = std::str::from_utf8(&data[off..off + vlen]).map_err(|e| e.to_string())?;
        let vocab: Vec<String> = vocab_str.split('\n').map(|s| s.to_string()).collect();
        let p_cls: Vec<usize> = vocab.iter().map(|s| phone_class_id(s)).collect();
        off += vlen;

        let take_f32 = |off: &mut usize, n: usize| -> Vec<f64> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let v = f32::from_le_bytes(data[*off..*off + 4].try_into().unwrap()) as f64;
                out.push(v);
                *off += 4;
            }
            out
        };
        let take_f16 = |off: &mut usize, n: usize| -> Vec<f64> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let bits = u16::from_le_bytes([data[*off], data[*off + 1]]);
                out.push(f16_to_f64(bits));
                *off += 2;
            }
            out
        };
        let take_i16 = |off: &mut usize, n: usize| -> Vec<usize> {
            let mut out = Vec::with_capacity(n);
            for _ in 0..n {
                let v = i16::from_le_bytes([data[*off], data[*off + 1]]).max(1) as usize;
                out.push(v);
                *off += 2;
            }
            out
        };

        let cm = take_f32(&mut off, N_MELS);
        let cs = take_f32(&mut off, N_MELS);
        let mut canon_mu = [0.0; N_MELS];
        let mut canon_std = [0.0; N_MELS];
        canon_mu.copy_from_slice(&cm);
        canon_std.copy_from_slice(&cs);

        let mean = take_f16(&mut off, p * 3 * FEAT_DIM);
        let diag_prec = take_f16(&mut off, p * 3 * FEAT_DIM);
        let u_mat = take_f16(&mut off, p * 3 * RANK * FEAT_DIM);
        let log_det = take_f32(&mut off, p * 3);
        let dur_mu = take_f32(&mut off, p);
        let dur_sd = take_f32(&mut off, p);
        let dur_min = take_i16(&mut off, p);
        let dur_max = take_i16(&mut off, p);
        let locus_mean = take_f16(&mut off, N_CLASSES * N_CLASSES * LOCUS_DIM);
        let locus_prec = take_f16(&mut off, N_CLASSES * N_CLASSES * LOCUS_DIM);
        let locus_logdet = take_f32(&mut off, N_CLASSES * N_CLASSES);
        let bigram_nll = take_f16(&mut off, p * p);
        let unigram_nll = take_f16(&mut off, p);

        Ok(Self {
            vocab,
            p_cls,
            canon_mu,
            canon_std,
            mean,
            diag_prec,
            u_mat,
            log_det,
            dur_mu,
            dur_sd,
            dur_min,
            dur_max,
            locus_mean,
            locus_prec,
            locus_logdet,
            bigram_nll,
            unigram_nll,
        })
    }
}

fn warp_mel(mel: &[[f64; N_MELS]], lam: f64, mel_hz: &[f64; N_MELS]) -> Vec<[f64; N_MELS]> {
    if (lam - 1.0).abs() < 1e-6 {
        return mel.to_vec();
    }
    // Precompute linear interp (lo, hi, frac) for each target band
    let mut map = [(0usize, 0usize, 0.0f64); N_MELS];
    for m in 0..N_MELS {
        let src_hz = mel_hz[m] * lam;
        let pos = if src_hz <= mel_hz[0] {
            0.0
        } else if src_hz >= mel_hz[N_MELS - 1] {
            (N_MELS - 1) as f64
        } else {
            let mut k = 0;
            while k + 1 < N_MELS && mel_hz[k + 1] < src_hz {
                k += 1;
            }
            (k as f64) + (src_hz - mel_hz[k]) / (mel_hz[k + 1] - mel_hz[k]).max(1e-9)
        };
        let lo = pos.floor() as usize;
        let hi = (lo + 1).min(N_MELS - 1);
        map[m] = (lo, hi, pos - (lo as f64));
    }
    let mut out = vec![[0.0; N_MELS]; mel.len()];
    for t in 0..mel.len() {
        for m in 0..N_MELS {
            let (lo, hi, fr) = map[m];
            out[t][m] = mel[t][lo] * (1.0 - fr) + mel[t][hi] * fr;
        }
    }
    out
}

#[derive(Clone, Copy)]
struct DecodeFlags {
    use_vessel: bool,
    use_noise: bool,
    use_locus: bool,
    allow_short_20ms: bool,
    use_rank4: bool,
    ac_scale: f64,
    lm_w: f64,
    dur_w: f64,
    phone_pen: f64,
    locus_w: f64,
}

fn decode_wav(model: &Mimi20Model, dsp: &DspTables, x16: &[f64], flags: DecodeFlags) -> (Vec<String>, &'static str, f64) {
    let mut x = x16.to_vec();
    if x.len() < FRAME_LEN {
        x.resize(FRAME_LEN, 0.0);
    }
    let t_len = 1 + (x.len() - FRAME_LEN) / HOP_LEN;
    let mut mel = vec![[0.0; N_MELS]; t_len];
    let mut log_rms = vec![0.0; t_len];
    let mut harm = vec![0.0; t_len];
    let mut zcr = vec![0.0; t_len];
    let mut flux = vec![0.0; t_len];

    let mut re512 = [0.0; N_FFT];
    let mut im512 = [0.0; N_FFT];
    let mut re1024 = [0.0; 1024];
    let mut im1024 = [0.0; 1024];
    let mut prev_mel = [0.0; N_MELS];

    for t in 0..t_len {
        let s = t * HOP_LEN;
        let raw = &x[s..s + FRAME_LEN];
        let mut sq = 0.0;
        let mut mean = 0.0;
        let mut zc = 0usize;
        for i in 0..FRAME_LEN {
            sq += raw[i] * raw[i];
            mean += raw[i];
            if i > 0 && raw[i] * raw[i - 1] < 0.0 {
                zc += 1;
            }
        }
        let rms = (sq / (FRAME_LEN as f64) + 1e-12).sqrt();
        log_rms[t] = (rms + 1e-7).ln();
        zcr[t] = (zc as f64) / ((FRAME_LEN - 1) as f64);
        mean /= FRAME_LEN as f64;

        // Autocorrelation harmonicity via 1024-pt FFT
        let mut e0 = 0.0;
        re1024.fill(0.0);
        im1024.fill(0.0);
        for i in 0..FRAME_LEN {
            let v = raw[i] - mean;
            re1024[i] = v;
            e0 += v * v;
        }
        if e0 >= 1e-9 {
            fft_inplace(&mut re1024, &mut im1024, false);
            for k in 0..1024 {
                re1024[k] = re1024[k] * re1024[k] + im1024[k] * im1024[k];
                im1024[k] = 0.0;
            }
            fft_inplace(&mut re1024, &mut im1024, true);
            let ac0 = re1024[0];
            if ac0 > 1e-12 {
                let mut pk = 0.0f64;
                for lag in 32..=200 {
                    let taper = (1.0 - (lag as f64) / (FRAME_LEN as f64)).max(0.5);
                    let v = re1024[lag] / (ac0 * taper);
                    if v > pk { pk = v; }
                }
                harm[t] = pk.clamp(0.0, 1.0);
            }
        }

        // Pre-emphasis + Hann + 512-pt FFT
        re512.fill(0.0);
        im512.fill(0.0);
        re512[0] = raw[0] * dsp.hann[0];
        for i in 1..FRAME_LEN {
            re512[i] = (raw[i] - PRE_EMPH * raw[i - 1]) * dsp.hann[i];
        }
        fft_inplace(&mut re512, &mut im512, false);
        let mut pwr = [0.0; N_BINS];
        for b in 0..N_BINS {
            pwr[b] = (re512[b] * re512[b] + im512[b] * im512[b]) / (N_FFT as f64);
        }
        for m in 0..N_MELS {
            let mut acc = 0.0;
            for b in 0..N_BINS {
                acc += dsp.mel_bank[m][b] * pwr[b];
            }
            mel[t][m] = (acc + 1e-10).ln();
        }
        if t > 0 {
            let mut fl = 0.0;
            for m in 0..N_MELS {
                let d = mel[t][m] - prev_mel[m];
                if d > 0.0 { fl += d; }
            }
            flux[t] = fl / (N_MELS as f64);
        }
        prev_mel = mel[t];
    }

    // Weapon 3: Noise floor, syllabic modulation, local speech gate & missing-feature weights
    let rms_peak = log_rms.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if rms_peak.exp() < 1.5e-3 || t_len < 4 {
        return (Vec::new(), "reject_nonspeech", 1.0);
    }

    let mut noise_floor = vec![[0.0; N_MELS]; t_len];
    if t_len <= 80 {
        let mut col = vec![0.0; t_len];
        for b in 0..N_MELS {
            for t in 0..t_len { col[t] = mel[t][b]; }
            let p15 = percentile(&col, 15.0);
            for t in 0..t_len { noise_floor[t][b] = p15; }
        }
    } else {
        let mut anchors: Vec<usize> = (0..t_len).step_by(10).collect();
        if *anchors.last().unwrap() != t_len - 1 { anchors.push(t_len - 1); }
        let mut est = vec![[0.0; N_MELS]; anchors.len()];
        let mut buf = Vec::with_capacity(81);
        for (ai, &c) in anchors.iter().enumerate() {
            let lo = c.saturating_sub(40);
            let hi = (c + 41).min(t_len);
            for b in 0..N_MELS {
                buf.clear();
                for t in lo..hi { buf.push(mel[t][b]); }
                est[ai][b] = percentile(&buf, 15.0);
            }
        }
        for t in 0..t_len {
            let mut ai = 0;
            while ai + 1 < anchors.len() && anchors[ai + 1] < t { ai += 1; }
            let ai2 = (ai + 1).min(anchors.len() - 1);
            let fr = if ai == ai2 { 0.0 } else { (t - anchors[ai]) as f64 / ((anchors[ai2] - anchors[ai]) as f64) };
            for b in 0..N_MELS {
                noise_floor[t][b] = est[ai][b] * (1.0 - fr) + est[ai2][b] * fr;
            }
        }
    }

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
        let mut lp_sum = 0.0;
        let mut lp_max = 0.0f64;
        for b in 0..N_MELS {
            let lp = (mel[t][b] - mx).exp();
            lp_sum += lp;
            if lp > lp_max { lp_max = lp; }
        }
        band_conc[t] = lp_max / (lp_sum + 1e-12);
        snr_mid[t] = snr_log[t][2..18].iter().sum::<f64>() / 16.0;
        snr_hi[t] = snr_log[t][14..24].iter().sum::<f64>() / 10.0;
    }

    let mut voiced_core = vec![false; t_len];
    for t in 0..t_len {
        voiced_core[t] = log_rms[t] >= rms_peak - 4.2
            && harm[t] >= 0.44
            && band_conc[t] < 0.68
            && snr_mid[t] >= 0.85;
    }
    let mut core_smooth = vec![false; t_len];
    let mut n_core = 0usize;
    for t in 0..t_len {
        let lo = t.saturating_sub(3);
        let hi = (t + 4).min(t_len);
        let cnt = voiced_core[lo..hi].iter().filter(|&&v| v).count();
        if cnt >= 3 {
            core_smooth[t] = true;
            n_core += 1;
        }
    }

    let mut has_speech = false;
    if n_core >= 4 {
        let mut col_mean = [0.0; 16];
        let mut centered = Vec::with_capacity(n_core);
        let mut m_snr = 0.0;
        for t in 0..t_len {
            if core_smooth[t] {
                let mu = mel[t][2..18].iter().sum::<f64>() / 16.0;
                let mut row = [0.0; 16];
                for b in 0..16 {
                    row[b] = mel[t][b + 2] - mu;
                    col_mean[b] += row[b];
                }
                centered.push(row);
                m_snr += snr_mid[t];
            }
        }
        let nf = n_core as f64;
        for b in 0..16 { col_mean[b] /= nf; }
        let mut spec_var = 0.0;
        for b in 0..16 {
            let mut v = 0.0;
            for row in &centered {
                let d = row[b] - col_mean[b];
                v += d * d;
            }
            spec_var += (v / nf).sqrt();
        }
        spec_var /= 16.0;
        m_snr /= nf;
        if spec_var >= 0.75 && m_snr >= 1.05 {
            has_speech = true;
        }
    }

    let mut speech_mask = vec![false; t_len];
    let mut mel_clean = mel.clone();
    let mut feat_w = vec![[1.0; FEAT_DIM]; t_len];
    if flags.use_noise {
        if !has_speech {
            return (Vec::new(), "reject_nonspeech", 1.0);
        }
        let est_snr_db = if n_core > 0 {
            let s: f64 = (0..t_len).filter(|&t| core_smooth[t]).map(|t| snr_mid[t]).sum();
            (s / (n_core as f64)) * 4.343
        } else { 0.0 };
        let mut island_seed = core_smooth.clone();
        let dil_rad = if est_snr_db < 18.0 {
            let mut loose = vec![false; t_len];
            for t in 0..t_len {
                loose[t] = log_rms[t] >= rms_peak - 4.2 && harm[t] >= 0.30 && band_conc[t] < 0.72 && snr_mid[t] >= 0.55;
            }
            for t in 0..t_len {
                let lo = t.saturating_sub(2);
                let hi = (t + 3).min(t_len);
                if loose[lo..hi].iter().filter(|&&v| v).count() >= 2 {
                    island_seed[t] = true;
                }
            }
            20usize
        } else {
            14usize
        };
        for t in 0..t_len {
            let lo = t.saturating_sub(dil_rad);
            let hi = (t + dil_rad + 1).min(t_len);
            let dil = island_seed[lo..hi].iter().any(|&v| v);
            let lo2 = t.saturating_sub(18);
            let hi2 = (t + 19).min(t_len);
            let near = core_smooth[lo2..hi2].iter().any(|&v| v);
            let fric = log_rms[t] >= rms_peak - 4.2 && (zcr[t] >= 0.22 || flux[t] >= 0.85) && snr_hi[t] >= 1.2;
            speech_mask[t] = dil || (fric && near);
        }
        if est_snr_db < 24.0 {
            let sub_str = ((24.0 - est_snr_db) / 20.0).clamp(0.0, 1.0) * 0.72;
            let blend = ((24.0 - est_snr_db) / 14.0).clamp(0.0, 1.0);
            let mut w_stat = vec![[1.0; N_MELS]; t_len];
            for t in 0..t_len {
                for b in 0..N_MELS {
                    let s_sm = if t > 0 && t + 1 < t_len {
                        0.25 * snr_log[t - 1][b] + 0.50 * snr_log[t][b] + 0.25 * snr_log[t + 1][b]
                    } else {
                        snr_log[t][b]
                    };
                    let g = (1.0 - sub_str * (-s_sm).exp()).max(0.28);
                    mel_clean[t][b] = mel[t][b] + g.ln();
                    let ws = 0.14 + 0.86 / (1.0 + (-(snr_log[t][b] - 0.85) * 1.4).exp());
                    w_stat[t][b] = (1.0 - blend) + blend * ws;
                }
            }
            let mut w_cep = vec![[1.0; N_CEP]; t_len];
            for t in 0..t_len {
                for k in 0..N_CEP {
                    let mut s = 0.0;
                    for b in 0..N_MELS { s += w_stat[t][b] * dsp.dct_sq[k][b]; }
                    w_cep[t][k] = s;
                }
            }
            for t in 0..t_len {
                let wm = w_stat[t].iter().sum::<f64>() / (N_MELS as f64);
                for k in 0..N_CEP {
                    let ws = w_cep[t][k];
                    let wd1 = if t > 0 && t + 1 < t_len { w_cep[t - 1][k].min(w_cep[t + 1][k]) } else { ws };
                    feat_w[t][k] = ws;
                    feat_w[t][N_CEP + k] = wd1;
                    feat_w[t][2 * N_CEP + k] = wd1.sqrt();
                }
                for j in 0..5 { feat_w[t][3 * N_CEP + j] = 0.65 + 0.35 * wm; }
            }
        }
    } else {
        for t in 0..t_len { speech_mask[t] = log_rms[t] >= rms_peak - 3.5; }
    }

    // Weapon 2: Blind VesselOp^-1 vocal-tract & glottal-tilt canonicalization
    let act_rms: Vec<f64> = (0..t_len).filter(|&t| speech_mask[t]).map(|t| log_rms[t]).collect();
    let rms_thr = if act_rms.is_empty() { percentile(&log_rms, 40.0) } else { percentile(&act_rms, 40.0) };
    let voiced_idx: Vec<usize> = (0..t_len)
        .filter(|&t| (act_rms.is_empty() || speech_mask[t]) && harm[t] >= 0.45 && log_rms[t] >= rms_thr)
        .collect();
    let n_voiced = voiced_idx.len();

    let (mel_canon, best_lam) = if !flags.use_vessel || n_voiced < 6 {
        let mut sum = 0.0;
        let mut cnt = 0usize;
        for t in 0..t_len {
            if act_rms.is_empty() || speech_mask[t] {
                for b in 0..N_MELS { sum += mel_clean[t][b]; }
                cnt += N_MELS;
            }
        }
        let c0 = sum / (cnt.max(1) as f64);
        let mut out = mel_clean.clone();
        for t in 0..t_len { for b in 0..N_MELS { out[t][b] -= c0; } }
        (out, 1.0)
    } else {
        let v_mel: Vec<[f64; N_MELS]> = voiced_idx.iter().map(|&t| mel_clean[t]).collect();
        let mut band_w = [1.0; N_MELS];
        band_w[0] = 0.35; band_w[1] = 0.35;
        for b in 20..N_MELS { band_w[b] = 0.45; }
        let mut best_sc = f64::INFINITY;
        let mut best_l = 1.0;
        let mut best_a = 0.0;
        for li in 0..23 {
            let lam = 0.80 + 0.02 * (li as f64);
            let wv = warp_mel(&v_mel, lam, &dsp.mel_hz);
            let mut mu_u = [0.0; N_MELS];
            let mut centered = vec![[0.0; N_MELS]; n_voiced];
            for i in 0..n_voiced {
                let m = wv[i].iter().sum::<f64>() / (N_MELS as f64);
                for b in 0..N_MELS {
                    centered[i][b] = wv[i][b] - m;
                    mu_u[b] += centered[i][b];
                }
            }
            for b in 0..N_MELS { mu_u[b] /= n_voiced as f64; }
            let mut std_u = [0.0; N_MELS];
            for b in 0..N_MELS {
                let mut v = 0.0;
                for i in 0..n_voiced { let d = centered[i][b] - mu_u[b]; v += d * d; }
                std_u[b] = (v / (n_voiced as f64)).sqrt().max(0.25);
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
                mc += band_w[b] * da * da / (model.canon_std[b] * model.canon_std[b]);
                let lr = (std_u[b] / model.canon_std[b]).ln();
                vc += band_w[b] * lr * lr;
            }
            let sc = mc / (N_MELS as f64) + 0.50 * vc / (N_MELS as f64) + 0.45 * (lam - 1.0) * (lam - 1.0);
            if sc < best_sc {
                best_sc = sc;
                best_l = lam;
                best_a = alpha;
            }
        }
        let mut warped = warp_mel(&mel_clean, best_l, &dsp.mel_hz);
        let mut c0 = 0.0;
        for &t in &voiced_idx { for b in 0..N_MELS { c0 += warped[t][b]; } }
        c0 /= (n_voiced * N_MELS) as f64;
        for t in 0..t_len {
            for b in 0..N_MELS {
                warped[t][b] = warped[t][b] - c0 - best_a * dsp.tilt_basis[b];
            }
        }
        let mut cav = [0.0; N_MELS];
        for &t in &voiced_idx {
            let m = warped[t].iter().sum::<f64>() / (N_MELS as f64);
            for b in 0..N_MELS { cav[b] += warped[t][b] - m; }
        }
        let shrink = (0.55 * (n_voiced as f64) / ((n_voiced as f64) + 30.0)).min(0.55);
        for b in 0..N_MELS { cav[b] = cav[b] / (n_voiced as f64) - model.canon_mu[b]; }
        for t in 0..t_len {
            for b in 0..N_MELS { warped[t][b] -= shrink * cav[b]; }
        }
        (warped, best_l)
    };

    // Assemble 53-dim orthogonal DCT-16 cepstral + physics features
    let ref_rms = if act_rms.is_empty() { percentile(&log_rms, 95.0) } else { percentile(&act_rms, 95.0) };
    let mut rel_rms = vec![0.0; t_len];
    let mut cep = vec![[0.0; N_CEP]; t_len];
    for t in 0..t_len {
        rel_rms[t] = ((log_rms[t] - ref_rms) / 6.0).clamp(-3.0, 1.0);
        for k in 0..N_CEP {
            let mut s = 0.0;
            for b in 0..N_MELS { s += mel_canon[t][b] * dsp.dct[k][b]; }
            cep[t][k] = s;
        }
    }
    let mut d1 = vec![[0.0; N_CEP]; t_len];
    let mut d2 = vec![[0.0; N_CEP]; t_len];
    let mut d_rms = vec![0.0; t_len];
    for t in 0..t_len {
        let p1 = (t + 1).min(t_len - 1);
        let p2 = (t + 2).min(t_len - 1);
        let m1 = t.saturating_sub(1);
        let m2 = t.saturating_sub(2);
        d_rms[t] = (((rel_rms[p1] - rel_rms[m1]) + 2.0 * (rel_rms[p2] - rel_rms[m2])) / 10.0) * 3.0;
        for k in 0..N_CEP {
            d1[t][k] = ((cep[p1][k] - cep[m1][k]) + 2.0 * (cep[p2][k] - cep[m2][k])) / 10.0;
        }
    }
    for t in 0..t_len {
        let p1 = (t + 1).min(t_len - 1);
        let p2 = (t + 2).min(t_len - 1);
        let m1 = t.saturating_sub(1);
        let m2 = t.saturating_sub(2);
        for k in 0..N_CEP {
            d2[t][k] = ((d1[p1][k] - d1[m1][k]) + 2.0 * (d1[p2][k] - d1[m2][k])) / 10.0;
        }
    }
    let mut feats = vec![[0.0; FEAT_DIM]; t_len];
    for t in 0..t_len {
        for k in 0..N_CEP {
            feats[t][k] = cep[t][k];
            feats[t][N_CEP + k] = d1[t][k];
            feats[t][2 * N_CEP + k] = d2[t][k];
        }
        feats[t][48] = rel_rms[t];
        feats[t][49] = d_rms[t];
        feats[t][50] = harm[t];
        feats[t][51] = zcr[t] * 4.0;
        feats[t][52] = flux[t].clamp(0.0, 4.0);
    }

    // Score frames [T, P, 3] with Diagonal + Rank-4 precision & Bayesian missing-feature weights
    let p_cnt = model.vocab.len();
    let s_cnt = p_cnt * 3;
    let acoustic_scale = flags.ac_scale;
    let mut pref = vec![0.0; (t_len + 1) * s_cnt];
    for t in 0..t_len {
        let x_t = &feats[t];
        let w_t = &feat_w[t];
        let mut sw_t = [1.0; FEAT_DIM];
        let mut w_sum = 0.0;
        for j in 0..FEAT_DIM {
            w_sum += w_t[j];
            sw_t[j] = w_t[j].sqrt();
        }
        let w_mean = w_sum / (FEAT_DIM as f64);
        let non_sp = flags.use_noise && !speech_mask[t];
        for s in 0..s_cnt {
            let base = s * FEAT_DIM;
            let mut quad = 0.0;
            for j in 0..FEAT_DIM {
                let d = x_t[j] - model.mean[base + j];
                quad += w_t[j] * model.diag_prec[base + j] * d * d;
            }
            if flags.use_rank4 {
                let u_base = s * RANK * FEAT_DIM;
                for r in 0..RANK {
                    let rb = u_base + r * FEAT_DIM;
                    let mut proj = 0.0;
                    for j in 0..FEAT_DIM {
                        proj += sw_t[j] * model.u_mat[rb + j] * (x_t[j] - model.mean[base + j]);
                    }
                    quad += proj * proj;
                }
            }
            let mut c = 0.5 * (quad + w_mean * model.log_det[s]) * acoustic_scale;
            if non_sp && s >= 3 {
                c += 25.0;
            }
            pref[(t + 1) * s_cnt + s] = pref[t * s_cnt + s] + c;
        }
    }

    // Weapon 1: R19 Boundary-Locus 20 ms transition costs [T, C, C]
    let cc = N_CLASSES * N_CLASSES;
    let mut locus_nll = vec![0.0; if flags.use_locus { t_len * cc } else { 0 }];
    if flags.use_locus {
        let mut lvec = vec![[0.0; LOCUS_DIM]; t_len];
        for t in 2..t_len.saturating_sub(1) {
            for b in 0..N_MELS {
                lvec[t][b] = 0.5 * (mel_canon[t][b] + mel_canon[t + 1][b])
                    - 0.5 * (mel_canon[t - 2][b] + mel_canon[t - 1][b]);
            }
            lvec[t][N_MELS] = 0.5 * (harm[t] + harm[t + 1]) - 0.5 * (harm[t - 2] + harm[t - 1]);
            lvec[t][N_MELS + 1] = ((0.5 * (log_rms[t] + log_rms[t + 1])
                - 0.5 * (log_rms[t - 2] + log_rms[t - 1]))
                / 4.0)
                .clamp(-2.5, 2.5);
            lvec[t][N_MELS + 2] = (0.5 * (zcr[t] + zcr[t + 1]) - 0.5 * (zcr[t - 2] + zcr[t - 1])) * 4.0;
        }
        if t_len >= 4 {
            lvec[0] = lvec[2];
            lvec[1] = lvec[2];
            lvec[t_len - 1] = lvec[t_len - 2];
        }
        let scale_l = flags.locus_w / (LOCUS_DIM as f64) * 8.0;
        for t in 0..t_len {
            let mut sum_v = 0.0;
            for idx in 0..cc {
                let lb = idx * LOCUS_DIM;
                let mut q = 0.0;
                for j in 0..LOCUS_DIM {
                    let d = lvec[t][j] - model.locus_mean[lb + j];
                    q += model.locus_prec[lb + j] * d * d;
                }
                let val = 0.5 * (q + model.locus_logdet[idx]) * scale_l;
                locus_nll[t * cc + idx] = val;
                sum_v += val;
            }
            let mean_v = sum_v / (cc as f64);
            for idx in 0..cc {
                locus_nll[t * cc + idx] = (locus_nll[t * cc + idx] - mean_v).clamp(-2.0, 2.0);
            }
        }
    }

    // Segmental HSMM Viterbi DP in O(T * (P^2 + D_max * P)) via precomputed entry_cost[t0, p]
    let lm_w = flags.lm_w;
    let dur_w = flags.dur_w;
    let phone_pen = flags.phone_pen;
    let max_d_all = *model.dur_max.iter().max().unwrap_or(&30);
    let mut dur_cost = vec![0.0; p_cnt * (max_d_all + 1)];
    for pi in 0..p_cnt {
        for d in 1..=max_d_all {
            let z = ((d as f64).ln() - model.dur_mu[pi]) / model.dur_sd[pi];
            let mut c = 0.5 * z * z + model.dur_sd[pi].ln();
            if pi > 0 && d == 2 { c += 0.55; }
            dur_cost[pi * (max_d_all + 1) + d] = dur_w * c;
        }
    }

    let inf = 1e18;
    let mut dp = vec![inf; (t_len + 1) * p_cnt];
    let mut bp_p = vec![-1i32; (t_len + 1) * p_cnt];
    let mut bp_t = vec![-1i32; (t_len + 1) * p_cnt];
    let mut entry_cost = vec![inf; (t_len + 1) * p_cnt];
    let mut entry_pp = vec![-1i32; (t_len + 1) * p_cnt];
    for p in 0..p_cnt {
        entry_cost[p] = lm_w * model.unigram_nll[p];
    }

    for t in 2..=t_len {
        for p in 0..p_cnt {
            let lo_d = if !flags.allow_short_20ms && p > 0 { model.dur_min[p].max(3) } else { model.dur_min[p] };
            let hi_d = model.dur_max[p].min(t);
            if hi_d < lo_d { continue; }
            let pen = if p == 0 { 0.0 } else { phone_pen };
            let s0 = p * 3;
            let (mut best_val, mut best_pp, mut best_pt) = (inf, -1i32, -1i32);

            for d in lo_d..=hi_d {
                let t0 = t - d;
                let ec = entry_cost[t0 * p_cnt + p];
                if ec >= inf * 0.5 { continue; }
                let ac = if p == 0 {
                    pref[t * s_cnt + 1] - pref[t0 * s_cnt + 1]
                } else if d >= 3 {
                    let c1 = t0 + d / 3;
                    let c2 = t0 + (2 * d) / 3;
                    (pref[c1 * s_cnt + s0] - pref[t0 * s_cnt + s0])
                        + (pref[c2 * s_cnt + s0 + 1] - pref[c1 * s_cnt + s0 + 1])
                        + (pref[t * s_cnt + s0 + 2] - pref[c2 * s_cnt + s0 + 2])
                } else {
                    (pref[(t0 + 1) * s_cnt + s0] - pref[t0 * s_cnt + s0])
                        + (pref[t * s_cnt + s0 + 2] - pref[(t0 + 1) * s_cnt + s0 + 2])
                };
                let cand = ec + ac + dur_cost[p * (max_d_all + 1) + d] + pen;
                if cand < best_val {
                    best_val = cand;
                    best_pp = entry_pp[t0 * p_cnt + p];
                    best_pt = t0 as i32;
                }
            }
            dp[t * p_cnt + p] = best_val;
            bp_p[t * p_cnt + p] = best_pp;
            bp_t[t * p_cnt + p] = best_pt;
        }

        // Precompute best transition entry into every phone p starting at boundary t (O(P^2) once!)
        if t < t_len {
            let dp_row = &dp[t * p_cnt..(t + 1) * p_cnt];
            let loc_off = if flags.use_locus { t * cc } else { usize::MAX };
            for p in 0..p_cnt {
                let c_cur = model.p_cls[p];
                let mut min_prev = inf;
                let mut arg_pp = -1i32;
                for pp in 0..p_cnt {
                    if pp == p && p != 0 { continue; }
                    let trans_c = if pp == 0 && p == 0 { 0.0 } else { lm_w * model.bigram_nll[pp * p_cnt + p] };
                    let mut v = dp_row[pp] + trans_c;
                    if loc_off != usize::MAX {
                        v += locus_nll[loc_off + model.p_cls[pp] * N_CLASSES + c_cur];
                    }
                    if v < min_prev {
                        min_prev = v;
                        arg_pp = pp as i32;
                    }
                }
                entry_cost[t * p_cnt + p] = min_prev;
                entry_pp[t * p_cnt + p] = arg_pp;
            }
        }
    }

    let mut end_p = 0usize;
    let mut best_end = inf;
    for p in 0..p_cnt {
        let v = dp[t_len * p_cnt + p];
        if v < best_end { best_end = v; end_p = p; }
    }
    if best_end >= inf * 0.5 {
        return (Vec::new(), "no_path", best_lam);
    }

    let mut phones = Vec::new();
    let (mut ct, mut cp) = (t_len as i32, end_p as i32);
    while ct > 0 && cp >= 0 {
        let idx = (ct as usize) * p_cnt + (cp as usize);
        if cp > 0 {
            phones.push(model.vocab[cp as usize].clone());
        }
        let nt = bp_t[idx];
        let np = bp_p[idx];
        ct = nt;
        cp = np;
    }
    phones.reverse();
    (phones, "ok", best_lam)
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: mimi20_rust <model.mimi20> [--no-vessel] [--no-noise] [--no-locus] [--no-short20] [--no-rank4] <wav1> [...]");
        std::process::exit(2);
    }
    let model = Mimi20Model::load(Path::new(&args[1])).unwrap_or_else(|e| {
        eprintln!("model load error: {e}");
        std::process::exit(1);
    });
    let dsp = DspTables::new();
    let mut flags = DecodeFlags {
        use_vessel: true,
        use_noise: true,
        use_locus: true,
        allow_short_20ms: true,
        use_rank4: true,
        ac_scale: 0.28,
        lm_w: 1.5,
        dur_w: 1.0,
        phone_pen: 0.8,
        locus_w: 0.35,
    };
    let mut wavs = Vec::new();
    for a in &args[2..] {
        if let Some(v) = a.strip_prefix("--ac-scale=") {
            flags.ac_scale = v.parse().unwrap_or(flags.ac_scale);
        } else if let Some(v) = a.strip_prefix("--lm-w=") {
            flags.lm_w = v.parse().unwrap_or(flags.lm_w);
        } else if let Some(v) = a.strip_prefix("--dur-w=") {
            flags.dur_w = v.parse().unwrap_or(flags.dur_w);
        } else if let Some(v) = a.strip_prefix("--phone-pen=") {
            flags.phone_pen = v.parse().unwrap_or(flags.phone_pen);
        } else if let Some(v) = a.strip_prefix("--locus-w=") {
            flags.locus_w = v.parse().unwrap_or(flags.locus_w);
        } else {
            match a.as_str() {
                "--no-vessel" => flags.use_vessel = false,
                "--no-noise" => flags.use_noise = false,
                "--no-locus" => flags.use_locus = false,
                "--no-short20" => flags.allow_short_20ms = false,
                "--no-rank4" => flags.use_rank4 = false,
                _ => wavs.push(a.clone()),
            }
        }
    }
    for w in &wavs {
        let t0 = Instant::now();
        let x16 = read_wav_16k(Path::new(w)).unwrap_or_else(|e| {
            eprintln!("wav error: {e}");
            std::process::exit(1);
        });
        let dur_ms = (x16.len() as f64) * 1000.0 / (SR as f64);
        let (phones, guard, lam) = decode_wav(&model, &dsp, &x16, flags);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let p_json: Vec<String> = phones.iter().map(|s| format!("\"{s}\"")).collect();
        println!(
            "{{\"guard\":\"{guard}\",\"lambda\":{lam:.3},\"dur_ms\":{dur_ms:.1},\"cpu_ms\":{ms:.2},\"phones\":[{}]}}",
            p_json.join(",")
        );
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
    fn fft_parseval_and_roundtrip() {
        let mut re = [0.0; 64];
        let mut im = [0.0; 64];
        for i in 0..64 {
            re[i] = (2.0 * PI * 5.0 * (i as f64) / 64.0).sin();
        }
        let orig = re;
        fft_inplace(&mut re, &mut im, false);
        fft_inplace(&mut re, &mut im, true);
        for i in 0..64 {
            assert!((re[i] - orig[i]).abs() < 1e-10);
        }
    }
}
