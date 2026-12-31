//! Zero-dependency Pure-Rust CLI for `tts_labo_glassbox_v060` & Bunshinkyoku Atomic Spooling
//!
//! Usage:
//!   cargo run --release -- --cast maru3 --engine aris --text "こんにちは、まるみっつぬくみです！" --atomic-out ./spool/turn_001.wav

use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;
use tts_labo_glassbox_v060::{
    encode_wav_16bit, speak_japanese_kana, AuditVerdict, CastPreset, EngineKind,
};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut text = String::from("こんにちは、ぶんしんきょくのフルグラスボックスおんせいです！");
    let mut out_path = String::from("out_rust_v060.wav");
    let mut cast_name = String::from("maru3");
    let mut engine = EngineKind::Aris22P2Z;
    let mut tempo: f64 = 1.0;
    let mut mora_ms_override: Option<f64> = None;
    let mut atomic = false;
    let mut strict_gate = false;

    let mut i = 0usize;
    while i < args.len() {
        match args[i].as_str() {
            "--text" if i + 1 < args.len() => { text = args[i + 1].clone(); i += 2; }
            "--out" if i + 1 < args.len() => { out_path = args[i + 1].clone(); i += 2; }
            "--atomic-out" if i + 1 < args.len() => { out_path = args[i + 1].clone(); atomic = true; i += 2; }
            "--cast" if i + 1 < args.len() => { cast_name = args[i + 1].clone(); i += 2; }
            "--tempo" if i + 1 < args.len() => {
                if let Ok(v) = args[i + 1].parse::<f64>() {
                    if v.is_finite() && v > 0.0 { tempo = v; }
                }
                i += 2;
            }
            "--mora-ms" if i + 1 < args.len() => {
                if let Ok(v) = args[i + 1].parse::<f64>() {
                    if v.is_finite() && v >= 50.0 { mora_ms_override = Some(v); }
                }
                i += 2;
            }
            "--engine" if i + 1 < args.len() => {
                engine = match args[i + 1].as_str() {
                    "vocaltrax" => EngineKind::VocalTrax44,
                    "biphonic" => EngineKind::Biphonic44,
                    _ => EngineKind::Aris22P2Z,
                };
                i += 2;
            }
            "--strict-gate" => { strict_gate = true; i += 1; }
            other if !other.starts_with("--") => { text = other.to_string(); i += 1; }
            _ => { i += 1; }
        }
    }

    let t0 = Instant::now();
    let mut preset = CastPreset::by_name(&cast_name).with_tempo(tempo);
    if let Some(ms) = mora_ms_override {
        preset.mora_sec = (ms / 1000.0).clamp(0.052, 0.240);
    }
    let (pcm, sr, audit) = speak_japanese_kana(&text, engine, preset);
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let dur_sec = (pcm.len() as f64) / (sr as f64);
    let rtf = dur_sec / (elapsed_ms / 1000.0).max(1e-6);

    if strict_gate && audit.verdict != AuditVerdict::PassSoberClean {
        eprintln!(
            "{{\"ok\":false,\"verdict\":\"{}\",\"boom_db\":{:.2},\"gap_low_db\":{:.2}}}",
            audit.verdict.as_str(),
            audit.boom_minus_core_db,
            audit.gap_low_below_2k_db
        );
        std::process::exit(2);
    }

    let wav_bytes = encode_wav_16bit(&pcm, sr as u32);
    let dest = PathBuf::from(&out_path);
    if atomic {
        let tmp = dest.with_extension("wav.tmp");
        fs::write(&tmp, &wav_bytes).expect("failed to write temporary WAV");
        fs::rename(&tmp, &dest).expect("failed atomic rename to WAV");
    } else {
        fs::write(&dest, &wav_bytes).expect("failed to write WAV");
    }

    println!(
        "{{\"ok\":true,\"cast\":\"{}\",\"verdict\":\"{}\",\"duration_sec\":{:.3},\"render_ms\":{:.2},\"rtf\":{:.1},\"boom_db\":{:.2},\"gap_low_db\":{:.2},\"gap_mid_db\":{:.2},\"out\":\"{}\"}}",
        preset.name,
        audit.verdict.as_str(),
        dur_sec,
        elapsed_ms,
        rtf,
        audit.boom_minus_core_db,
        audit.gap_low_below_2k_db,
        audit.gap_mid_2k_4k_db,
        out_path
    );
}
