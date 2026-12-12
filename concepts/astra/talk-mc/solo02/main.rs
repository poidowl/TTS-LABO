//! Astra Solo 02. Build with rustc --edition=2021 -O main.rs -o astra
mod kana;
mod voice;
fn koe(rows: &[[u8; 52]]) -> Vec<u8> {
    let mut out = b"KOE1".to_vec();
    out.extend(1u16.to_le_bytes());
    out.extend(24000u32.to_le_bytes());
    out.extend((rows.len() as u32 * 240).to_le_bytes());
    out.extend(240u16.to_le_bytes());
    for r in rows {
        out.extend(r)
    }
    out
}
fn wav(y: &[f32]) -> Vec<u8> {
    let size = y.len() as u32 * 2;
    let mut out = b"RIFF".to_vec();
    out.extend((36 + size).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1, 0, 1, 0]);
    out.extend(24000u32.to_le_bytes());
    out.extend(48000u32.to_le_bytes());
    out.extend([2, 0, 16, 0]);
    out.extend(b"data");
    out.extend(size.to_le_bytes());
    for v in y {
        out.extend(((v * 32767.).round() as i16).to_le_bytes())
    }
    out
}
fn main() -> Result<(), String> {
    let a: Vec<_> = std::env::args().collect();
    if !(3..=4).contains(&a.len()) {
        return Err("usage: astra KANA OUTPUT_PREFIX [SPEED]".into());
    }
    let rate = a
        .get(3)
        .map_or(Ok(1.), |x| x.parse())
        .map_err(|_| "invalid speed")?;
    let (r, y) = voice::synth(&a[1], rate)?;
    for (ext, data) in [("koe", koe(&r)), ("wav", wav(&y))] {
        std::fs::write(format!("{}.{}", a[2], ext), data).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod frontend_tests {
    use super::*;
    #[test]
    fn equivalent_scripts() {
        let (a, x) = voice::synth("きょう、はっぴょう。", 1.).unwrap();
        let (b, y) = voice::synth("キョウ、ハッピョウ。", 1.).unwrap();
        assert_eq!(a, b);
        assert_eq!(x, y);
    }
    #[test]
    fn context() {
        let s = kana::score("あした、しんぱい。", 1.).unwrap();
        assert!(s.events[1].devoiced);
        assert_eq!(s.events[4].n_place, Some(kana::Place::Lab));
        assert!(s.events[3].is_phrase_start);
        assert!(
            kana::score("かった", 1.).unwrap().f0_fr.len()
                > kana::score("かた", 1.).unwrap().f0_fr.len()
        );
        assert!(
            kana::score("あー", 1.).unwrap().f0_fr.len()
                > kana::score("あ", 1.).unwrap().f0_fr.len()
        );
    }
    #[test]
    fn rejects_unknowns() {
        for t in ["明日", "。", "ー", "ゃ", "abc", ""] {
            assert!(voice::synth(t, 1.).is_err());
        }
        assert!(voice::synth("あ", f64::NAN).is_err());
    }
    #[test]
    fn long_phrase_gets_air() {
        let text = "まもなく".repeat(10);
        let s = kana::score(&text, 1.).unwrap();
        let (a, _) = voice::synth(&text, 1.).unwrap();
        assert!(!s.inhales.is_empty());
        for (start, len) in s.inhales {
            assert!(a[start..start + len].iter().all(|m| m[..2] == [0, 0]));
            assert!(a[start + len / 2][40..].iter().any(|&x| x > 0));
        }
    }
    #[test]
    fn tempo_and_format() {
        let mut last = usize::MAX;
        for speed in [0.65, 1., 1.6] {
            let (r, y) = voice::synth("やわらかい、こえですか？", speed).unwrap();
            assert!(y.len() < last);
            last = y.len();
            assert_eq!(y.len(), r.len() * 240);
            assert_eq!(koe(&r).len(), 16 + 52 * r.len());
            assert_eq!(wav(&y).len(), 44 + 2 * y.len());
            assert!(y.iter().all(|x| x.abs() <= 0.901));
        }
    }
    #[test]
    fn corpus() {
        for line in include_str!("lines.txt").lines() {
            let (r, y) = voice::synth(line, 1.).unwrap();
            assert_eq!(r.len() * 240, y.len());
            assert!(y.iter().all(|x| x.abs() <= 0.901));
            assert!(y.iter().any(|x| x.abs() > 0.1));
        }
    }
}
