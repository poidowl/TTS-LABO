//! Isolated, dependency-free KOE1 resolver passes. Compile with --edition=2021.
//! See README for the guide and score contract. No synthesis frontend here.
use std::{f64::consts::PI, fs, io::Write, path::Path};

type Frame = [u8; 52];
const H: usize = 240;
mod carry;
mod sweet09;
mod sweet10;
mod sweet11;
mod sweet12;
mod sweet13;

#[derive(Clone, Copy, PartialEq)]
enum C {
    None,
    K,
    T,
    S,
    Other,
}
#[derive(Clone, Copy, PartialEq)]
enum MoraKind {
    Cv,
    Long,
    Pau,
    Other,
}
mod kuda {
    pub(super) type MoraEvent = super::Mora;
    pub mod text {
        #[derive(Clone, Copy, PartialEq)]
        pub enum Vowel {
            A,
            I,
            U,
            E,
            O,
        }
        impl Vowel {
            pub fn index(self) -> usize {
                self as usize
            }
        }
    }
    // Timing fixtures for the upstream unit tests only. This is not a reader.
    #[cfg(test)]
    pub mod score {
        use super::super::*;
        #[derive(Default)]
        pub struct ScoreOptions {
            _unused: bool,
        }
        pub fn build_score(t: &str, _: &ScoreOptions) -> Score {
            let rows=match t {
                "かたさ。" => "0.42 0.48 0.56 Cv K a false true\n0.56 0.62 0.72 Cv T a false false\n0.72 0.81 0.91 Cv S a false false",
                "おかえり。" => "0.42 0.42 0.51 Cv None o false true\n0.51 0.58 0.67 Cv K a false false",
                "あした、きょう。" => "0.42 0.42 0.51 Cv None a false true\n0.51 0.61 0.66 Cv S i true false\n0.66 0.72 0.84 Cv T a false false",
                "あおうね。" => "0.42 0.42 0.51 Cv None a false true ア false\n0.51 0.51 0.60 Cv None o false false オ false\n0.60 0.60 0.70 Long None o false false ー false\n0.70 0.76 0.90 Cv Other e false false ネ false",
                _ => panic!("unknown fixture"),
            };
            Score {
                events: parse_events(rows, 2.4),
                f0_fr: vec![300.; 480],
                fpz: 0.005,
            }
        }
    }
}
use kuda::text::Vowel;
struct Mora {
    raw: String,
    pal: bool,
    a: f64,
    c_end: f64,
    e: f64,
    v: Option<Vowel>,
    c: C,
    kind: MoraKind,
    devoiced: bool,
    is_phrase_start: bool,
}
struct Score {
    events: Vec<Mora>,
    f0_fr: Vec<f64>,
    fpz: f64,
}

fn parse_events(s: &str, duration: f64) -> Vec<Mora> {
    let mut last = 0.;
    let mut cols = None;
    s.lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            let f: Vec<_> = l.split_whitespace().collect();
            assert!(matches!(f.len(), 8 | 10), "expected eight or ten columns");
            assert_eq!(*cols.get_or_insert(f.len()), f.len(), "mixed event formats");
            let a: f64 = f[0].parse().unwrap();
            let c_end = f[1].parse().unwrap();
            let e = f[2].parse().unwrap();
            assert!(
                a >= 0. && a + 1e-9 >= last && a <= c_end && c_end <= e && e <= duration + 0.01,
                "invalid event interval"
            );
            last = e;
            Mora {
                raw: f.get(8).unwrap_or(&"").to_string(),
                pal: f.get(9).is_some_and(|v| v.parse().unwrap()),
                a,
                c_end,
                e,
                kind: match f[3] {
                    "Cv" => MoraKind::Cv,
                    "Long" => MoraKind::Long,
                    "Pau" => MoraKind::Pau,
                    _ => MoraKind::Other,
                },
                c: match f[4] {
                    "None" => C::None,
                    "K" => C::K,
                    "T" => C::T,
                    "S" => C::S,
                    _ => C::Other,
                },
                v: match f[5] {
                    "-" => None,
                    "a" => Some(Vowel::A),
                    "e" => Some(Vowel::E),
                    "i" => Some(Vowel::I),
                    "o" => Some(Vowel::O),
                    "u" => Some(Vowel::U),
                    _ => panic!("invalid vowel"),
                },
                devoiced: f[6].parse().unwrap(),
                is_phrase_start: f[7].parse().unwrap(),
            }
        })
        .collect()
}

fn host(rows: &mut [Frame], sc: &Score, text: &str) {
    // Sweet 13 starts from 09. Never stack the two voice designs.
    let style = std::env::var("KOE_SWEET13").unwrap_or_default();
    if style == "0"
        || [
            "KOE_SWEET05",
            "KOE_SWEET09",
            "KOE_SWEET10",
            "KOE_SWEET11",
            "KOE_SWEET12",
        ]
        .iter()
        .any(|key| std::env::var(key).as_deref() == Ok("0"))
    {
        sweet10::apply(rows, sc);
        sweet11::apply(rows, sc);
        sweet12::apply(rows, sc);
    } else if style != "09" {
        let cues: Vec<_> = sc
            .events
            .iter()
            .map(|e| sweet13::Cue {
                start: e.a,
                vowel: e.c_end,
                end: e.e,
                voiced: !e.devoiced && e.v.is_some(),
                stop: matches!(e.c, C::K | C::T),
                pause: e.kind == MoraKind::Pau,
                front: matches!(e.v, Some(Vowel::E | Vowel::I)),
                address: matches!(e.raw.as_str(), "ネ" | "ヨ" | "ね" | "よ"),
            })
            .collect();
        let before = (std::env::var("KOE_SWEET14").as_deref() == Ok("1")).then(|| rows.to_vec());
        sweet13::speak(rows, &cues, text, &grid::<28>(10800.), energy);
        if let Some(saved) = before {
            carry::carry(&saved, rows, energy, 1.);
        }
        if std::env::var("KOE_SWEET13_AIR").as_deref() != Ok("0") {
            sweet10::vowel_air(rows, sc);
        }
    }
}

fn main() -> std::io::Result<()> {
    let paths: Vec<_> = std::env::args_os().skip(1).collect();
    assert!(
        matches!(paths.len(), 5 | 6),
        "lab base.koe guide.f32 pitch.f64 events.tsv out.koe [utterance]"
    );
    let mut file = fs::read(&paths[0])?;
    assert!(
        file.len() >= 16
            && &file[..6] == b"KOE1\x01\0"
            && file[6..10] == 24000u32.to_le_bytes()
            && file[14..16] == 240u16.to_le_bytes()
    );
    let n = u32::from_le_bytes(file[10..14].try_into().unwrap()) as usize;
    assert!((1..=720000).contains(&n) && file.len() == 16 + 52 * n.div_ceil(H));
    let mut rows: Vec<Frame> = file[16..]
        .chunks_exact(52)
        .map(|r| r.try_into().unwrap())
        .collect();
    assert!(rows
        .iter()
        .all(|r| hz(r) == 0. || (65.0..=650.0).contains(&hz(r))));
    let raw = fs::read(&paths[1])?;
    assert_eq!(raw.len(), n * 4);
    let x: Vec<_> = raw
        .chunks_exact(4)
        .map(|r| f32::from_le_bytes(r.try_into().unwrap()))
        .collect();
    assert!(x.iter().all(|x| x.is_finite()));
    let p = fs::read(&paths[2])?;
    assert!(!p.is_empty() && p.len() % 8 == 0 && (p.len() / 8).abs_diff(n.div_ceil(120)) <= 1);
    let f0_fr: Vec<_> = p
        .chunks_exact(8)
        .map(|r| f64::from_le_bytes(r.try_into().unwrap()))
        .collect();
    assert!(f0_fr.iter().all(|v| v.is_finite()));
    let events = parse_events(&fs::read_to_string(&paths[3])?, n as f64 / 24000.);
    let sc = Score {
        events,
        f0_fr,
        fpz: 0.005,
    };
    sweet09::apply(&mut rows, &sc, &x);
    // No sixth argument keeps the old lab CLI and all archived commands.
    if let Some(line) = paths.get(5) {
        let text = line.to_str().expect("expected a UTF-8 utterance");
        assert!(
            !text.trim().is_empty(),
            "provide the utterance, including punctuation"
        );
        assert!(
            sc.events.first().is_some_and(|e| !e.raw.is_empty()),
            "Sweet 13 needs ten-column events"
        );
        host(&mut rows, &sc, text);
    } else {
        sweet10::apply(&mut rows, &sc);
        if sc.events.first().is_some_and(|e| !e.raw.is_empty()) {
            sweet11::apply(&mut rows, &sc);
            sweet12::apply(&mut rows, &sc);
        }
    }
    file[16..].copy_from_slice(rows.as_flattened());
    fs::File::create_new(Path::new(&paths[4]))?.write_all(&file)
}
fn bell(x: f64, c: f64, s: f64) -> f64 {
    (-0.5 * ((x - c) / s).powi(2)).exp()
}
fn db(x: f64) -> f64 {
    10. * x.max(1e-12).log10()
}
fn pow(x: f64) -> f64 {
    10f64.powf(x / 10.)
}
fn q(x: f64) -> u8 {
    ((x + 95.) * 2.).round().clamp(0., 255.) as u8
}
fn val(x: u8) -> f64 {
    x as f64 * 0.5 - 95.
}
fn hz(m: &Frame) -> f64 {
    u16::from_le_bytes([m[0], m[1]]) as f64 / 32.
}
fn set(m: &mut Frame, f: f64) {
    m[..2].copy_from_slice(&((32. * f).round() as u16).to_le_bytes())
}
fn median(mut v: Vec<f64>) -> f64 {
    if v.is_empty() {
        return 0.;
    }
    v.sort_unstable_by(f64::total_cmp);
    (v[v.len() / 2] + v[(v.len() - 1) / 2]) * 0.5
}
fn grid<const N: usize>(top: f64) -> [f64; N] {
    let k = 1. / 0.00437;
    std::array::from_fn(|i| (70. + k) * ((top + k) / (70. + k)).powf(i as f64 / (N - 1) as f64) - k)
}
fn interp(x: &[f64], u: f64) -> f64 {
    let u = u.clamp(0., (x.len() - 1) as f64);
    let j = u as usize;
    x[j] + (u - j as f64) * (x[(j + 1).min(x.len() - 1)] - x[j])
}
fn erb(x: f64, n: usize, top: f64) -> f64 {
    let k = 1. / 0.00437;
    (n - 1) as f64 * ((x + k) / (70. + k)).ln() / ((top + k) / (70. + k)).ln()
}
fn smooth(v: &[f64], s: f64) -> Vec<f64> {
    let n = (4. * s).round() as isize;
    let w: Vec<_> = (-n..=n).map(|d| bell(d as f64, 0., s)).collect();
    let sum = w.iter().sum::<f64>();
    (0..v.len())
        .map(|i| {
            w.iter()
                .enumerate()
                .map(|(j, a)| a * v[((i + j) as isize - n).clamp(0, v.len() as isize - 1) as usize])
                .sum::<f64>()
                / sum
        })
        .collect()
}
type Spectrum = [(f64, f64); 512];
fn fft(a: &mut Spectrum, inv: bool) {
    for i in 0usize..512 {
        let j = i.reverse_bits() >> (usize::BITS - 9);
        if i < j {
            a.swap(i, j)
        }
    }
    for k in 0..9 {
        let h = 1 << k;
        let (s, c) = ((if inv { PI } else { -PI }) / h as f64).sin_cos();
        for row in a.chunks_exact_mut(2 * h) {
            let (mut x, mut y) = (1., 0.);
            for i in 0..h {
                let (re, im) = row[i + h];
                let (u, v) = (x * re - y * im, x * im + y * re);
                let (b, d) = row[i];
                row[i] = (b + u, d + v);
                row[i + h] = (b - u, d - v);
                (x, y) = (x * c - y * s, x * s + y * c);
            }
        }
    }
    if inv {
        for z in a {
            z.0 /= 512.;
            z.1 /= 512.;
        }
    }
}
fn energy(x: &[f64], f: f64) -> f64 {
    db((1..=(10800. / f) as usize)
        .map(|k| pow(interp(x, erb(k as f64 * f, 28, 10800.))))
        .sum())
}
