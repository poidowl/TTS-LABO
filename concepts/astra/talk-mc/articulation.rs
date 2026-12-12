//! Astra Talk MC articulation controls from Nice_boat_period 5eaaa81.
//! Standalone subset. Time in seconds, F2 in Hz, level offsets in dB.
use std::f64::consts::PI;
#[derive(Debug, Copy, Clone, PartialEq)]
pub enum C {
    K,
    G,
    P,
    B,
    T,
    D,
    M,
    N,
    R,
    S,
    Sh,
    Ch,
    Ts,
    H,
    F,
    Z,
    J,
    Y,
    W,
    None,
}
#[derive(Debug, Copy, Clone, PartialEq)]
pub enum Place {
    Lab,
    Alv,
    Pal,
    VelA,
    Vel,
    VelF,
    Uvl,
}

fn bell(x: f64, c: f64, s: f64) -> f64 {
    (-0.5 * ((x - c) / s).powi(2)).exp()
}
fn target(v: &str) -> [f64; 4] {
    match v {
        "a" => [935., 1640., 3430., 0.],
        "i" => [345., 2970., 3720., -2.],
        "e" => [625., 2430., 3400., -1.],
        "o" => [530., 980., 3120., -1.],
        "n" => [285., 1090., 2340., -6.],
        "b" => [240., 975., 2280., -10.],
        "y" => [320., 2900., 3750., -3.],
        "w" => [360., 830., 2660., -3.],
        _ => [405., 1520., 3000., -3.],
    }
}
// Place cues live around the release. Keep the existing score clock,
// voiced/unvoiced decisions and the dictionary's /ma/ envelope.
pub fn articulation(c: C, dt: f64, duration: f64, f2: f64) -> (f64, f64, f64) {
    if duration <= 0. || dt < -duration || dt >= 0.040 {
        return (f2, 0., 0.);
    }
    let locus = match c {
        C::M | C::B | C::P => 850.,
        C::N | C::D | C::T | C::R => 1830.,
        C::K | C::G => (f2 + 380.).min(2700.),
        _ => return (f2, 0., 0.),
    };
    // Approach the constriction then release into the vowel.
    let span = if dt < 0. { duration.min(0.035) } else { 0.040 };
    let weight = (1. - dt.abs() / span).max(0.);
    let colour = f2 + 0.42 * weight * (locus - f2);
    if dt >= 0. {
        return (colour, 0., 0.);
    }
    if c == C::R {
        let tap = bell(dt, -duration * 0.5, 0.007);
        return (colour, 0., -4. * tap);
    }
    if !matches!(c, C::K | C::G | C::P | C::B | C::T | C::D) {
        return (colour, 0., 0.);
    }
    let release = bell(dt, -0.016, 0.008);
    let closure = ((-dt - 0.024) / 0.012).clamp(0., 1.);
    let air = 2.5 * release - 4. * closure;
    (colour, air, -2. * closure)
}

// Preserve the fricative tail into the vowel. Only affricates need a
// quiet closure before the hiss. Work in relative time for fast speech.
pub fn sibilant_db(c: C, phase: f64) -> f64 {
    if !(0.0..1.0).contains(&phase) {
        return 0.;
    }
    match c {
        C::Ch | C::Ts => -7. * (1. - (phase / 0.64).min(1.).powi(2)).powi(2),
        C::S | C::Sh => {
            let ease = -2.5 * bell(phase, 0., 0.23);
            ease + 1.5 * bell(phase, 0.75, 0.14)
        }
        _ => 0.,
    }
}

// A moraic nasal anticipates the next closure. These are partial F2
// targets for this voice, not transcriptions of the following vowel.
pub fn nasal_f2(place: Option<Place>, phase: f64) -> f64 {
    let base = target("n")[1];
    let goal = match place {
        Some(Place::Lab) => 890.,
        Some(Place::Alv) => 1480.,
        Some(Place::Pal) => 1750.,
        Some(Place::VelA) => 1290.,
        Some(Place::Vel) => 1420.,
        Some(Place::VelF) => 1590.,
        _ => return base,
    };
    let u = (phase / 0.72).clamp(0., 1.);
    base + (goal - base) * u * u * (3. - 2. * u)
}

// Partial adjustment to the guide spectrum. Keep the central portion
// of the frication distinct and taper to zero at both boundaries.
pub fn breath_colour(c: C, v: &str, pal: bool, phase: f64) -> (f64, f64) {
    if !(0.0..1.0).contains(&phase) {
        return (0., 0.);
    }
    let mix = (PI * phase).sin();
    match c {
        C::H if pal || v == "i" => (3300., 3. * mix),
        C::H if v == "a" => (1640., 1.8 * mix),
        C::H if v == "o" => (1150., 1.8 * mix),
        C::H if v == "e" => (2430., 1.2 * mix),
        C::F if v == "u" && !pal => (5200., -3.5 * mix),
        _ => (0., 0.),
    }
}

// One articulation per event. No frame indices or clock in this description.
// The caller maps the consonant to [0,1) and the vowel to [1,2].
#[derive(Clone, Copy)]
pub enum Gesture {
    Glide { from: [f64; 4], to: [f64; 4] },
    Buzz { closure: f64 },
}

impl Gesture {
    pub fn plan(c: C, v: &str, phrase_start: bool) -> Option<Self> {
        match c {
            C::Y | C::W => Some(Self::Glide {
                from: target(if c == C::Y { "y" } else { "w" }),
                to: target(v),
            }),
            C::Z | C::J => Some(Self::Buzz {
                closure: if phrase_start { 4. } else { 1.5 },
            }),
            _ => None,
        }
    }

    pub fn apply(self, phase: f64, form: &mut [f64; 4], air: &mut f64) {
        match self {
            Self::Glide { from, to } if (0.0..1.30).contains(&phase) => {
                // Retain the glide into the vowel, then meet the vowel at zero slope.
                let u = ((phase - 0.58) / 0.72).clamp(0., 1.);
                let open = u * u * (3. - 2. * u);
                for j in 0..4 {
                    form[j] = from[j] + open * (to[j] - from[j]);
                }
            }
            Self::Buzz { closure } if (0.0..1.0).contains(&phase) => {
                // Ease friction while retaining the periodic part of voiced Z/J.
                let pulse = (PI * phase).sin();
                *air -= closure * pulse * (1. - phase);
                form[3] += 2. * pulse;
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glide_is_independent_of_clock_and_reaches_vowel() {
        for c in [C::Y, C::W] {
            let plan = Gesture::plan(c, "a", false).unwrap();
            let mut air = 0.;
            let mut f = target("a");
            let mut distance = f64::INFINITY;
            for tick in 0..=130 {
                let phase = tick as f64 / 100.;
                f = target("a");
                plan.apply(phase, &mut f, &mut air);
                let d = (f[1] - target("a")[1]).abs();
                assert!(d <= distance);
                distance = d;
            }
            assert_eq!(f, target("a"));
            assert_eq!(air, 0.);
        }
        assert!(Gesture::plan(C::K, "a", true).is_none());
    }

    #[test]
    fn buzz_preserves_vowel_and_softens_initial_noise() {
        for c in [C::Z, C::J] {
            let sample = |start, phase| {
                let mut f = target("b");
                let mut air = 0.;
                Gesture::plan(c, "i", start)
                    .unwrap()
                    .apply(phase, &mut f, &mut air);
                (f, air)
            };
            assert!(sample(true, 0.4).1 < sample(false, 0.4).1);
            assert!(sample(false, 0.4).0[3] > target("b")[3]);
            assert_eq!(sample(true, 1.), (target("b"), 0.));
        }
    }

    #[test]
    fn breath_tracks_place_and_only_shapes_frication() {
        let hi = breath_colour(C::H, "i", false, 0.5);
        assert_eq!(hi, breath_colour(C::H, "a", true, 0.5));
        assert!(hi.0 > breath_colour(C::H, "a", false, 0.5).0);
        assert!(hi.1 > 0.);
        assert!(breath_colour(C::F, "u", false, 0.5).1 < 0.);
        assert_eq!(breath_colour(C::F, "a", false, 0.5).1, 0.);
        assert_eq!(breath_colour(C::S, "i", false, 0.5).1, 0.);
        for phase in [-0.1, 0., 1., 1.1] {
            assert_eq!(breath_colour(C::H, "i", false, phase).1, 0.);
        }
    }

    #[test]
    fn nasal_anticipates_the_next_place_without_changing_final_n() {
        let base = target("n")[1];
        for p in [
            Place::Lab,
            Place::Alv,
            Place::Pal,
            Place::VelA,
            Place::Vel,
            Place::VelF,
        ] {
            assert_eq!(nasal_f2(Some(p), 0.), base);
            let end = nasal_f2(Some(p), 1.);
            assert_eq!(end, nasal_f2(Some(p), 0.8));
            assert!((nasal_f2(Some(p), 0.36) - (base + end) / 2.).abs() < 1e-6);
        }
        assert!(nasal_f2(Some(Place::Lab), 1.) < base);
        assert!(nasal_f2(Some(Place::Alv), 1.) > base);
        assert_eq!(nasal_f2(Some(Place::Uvl), 1.), base);
        assert_eq!(nasal_f2(None, 1.), base);
    }

    #[test]
    fn sibilants_distinguish_friction_from_closure() {
        for c in [C::S, C::Sh, C::Ch, C::Ts] {
            assert_eq!(sibilant_db(c, -0.1), 0.);
            assert_eq!(sibilant_db(c, 1.), 0.);
            assert!(sibilant_db(c, 0.1) < sibilant_db(c, 0.75));
        }
        for (stop, hiss) in [(C::Ch, C::Sh), (C::Ts, C::S)] {
            assert!(sibilant_db(stop, 0.2) < sibilant_db(hiss, 0.2) - 3.);
            assert_eq!(sibilant_db(stop, 0.75), 0.);
            assert!(sibilant_db(hiss, 0.75) <= 1.5);
        }
        for c in [C::K, C::M, C::H, C::Z, C::None] {
            assert_eq!(sibilant_db(c, 0.1), 0.);
        }
    }

    #[test]
    fn articulation_is_local_and_place_dependent() {
        use super::*;
        for c in [C::K, C::G, C::P, C::B, C::T, C::D] {
            assert!(articulation(c, -0.045, 0.060, 1600.).1 < 0.);
            assert!(articulation(c, -0.016, 0.060, 1600.).1 > 2.);
            assert_eq!(articulation(c, 0.040, 0.060, 1600.), (1600., 0., 0.));
            assert_eq!(articulation(c, 0., 0., 1600.), (1600., 0., 0.));
        }
        assert!(articulation(C::M, 0., 0.05, 1600.).0 < 1600.);
        assert!(articulation(C::N, 0., 0.05, 1600.).0 > 1600.);
        assert_eq!(articulation(C::R, -0.016, 0.032, 1600.).2, -4.);
        for c in [C::S, C::Sh, C::H, C::Ts, C::None] {
            assert_eq!(articulation(c, -0.015, 0.060, 1600.), (1600., 0., 0.));
        }
    }
}
