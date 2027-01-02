//! Keep the lower harmonic trajectories of a performed line when its melody changes.
//! All data comes from the score of the current utterance. 24 kHz KOE1 v1.
type Frame = [u8; 52];

fn hz(r: &Frame) -> f64 {
    u16::from_le_bytes([r[0], r[1]]) as f64 / 32.0
}
fn response(a: &[f64; 28], f: f64) -> (f64, usize, f64) {
    let k: f64 = 1.0 / 0.00437;
    let u = (27.0 * ((f + k) / (70.0 + k)).ln() / ((10800. + k) / (70. + k)).ln()).clamp(0., 27.);
    let i = (u as usize).min(26);
    let w = u - i as f64;
    (a[i] * (1. - w) + a[i + 1] * w, i, w)
}
fn envelope(r: &Frame) -> [f64; 28] {
    std::array::from_fn(|i| r[i + 4] as f64 * 0.5 - 95.)
}
pub fn carry(before: &[Frame], after: &mut [Frame], energy: fn(&[f64], f64) -> f64, strength: f64) {
    assert_eq!(before.len(), after.len());
    assert!((0.0..=1.0).contains(&strength));
    if strength == 0. {
        return;
    }
    for (a, b) in before.iter().zip(after) {
        let (f, g) = (hz(a), hz(b));
        if !(120.0..=550.0).contains(&f) || !(120.0..=550.0).contains(&g) || a == b {
            continue;
        }
        let reference = envelope(a);
        let current = envelope(b);
        let mut next = current;
        let h1 = response(&reference, f).0;
        let t1 = response(&current, g).0;
        let mut delta = [0.; 5];
        for (j, d) in delta.iter_mut().enumerate() {
            let k = (j + 2) as f64;
            let r0 = response(&reference, f * k).0 - h1;
            let r1 = response(&current, g * k).0 - t1;
            let weight = [1., 1., 0.92, 0.68, 0.30][j];
            *d = (r0 - r1).clamp(-5., 5.) * weight * strength;
        }
        // Project changes at audible partials onto the two adjacent ERB knots.
        // Start at the top to give the first three partials priority.
        for _ in 0..2 {
            for j in (0..5).rev() {
                let freq = g * (j + 2) as f64;
                let (now, i, w) = response(&next, freq);
                let err = response(&current, freq).0 + delta[j] - now;
                let step = err / (w * w + (1. - w) * (1. - w) + 0.02);
                next[i] += step * (1. - w);
                next[i + 1] += step * w;
            }
        }
        // Keep the phrase pressure. Limit knot movement even if harmonics crowd.
        for (x, y) in next.iter_mut().zip(current) {
            *x = y + (*x - y).clamp(-6., 6.);
        }
        let shift = energy(&current, g) - energy(&next, g);
        for (v, x) in b[4..32].iter_mut().zip(next) {
            *v = ((x + shift + 95.) * 2.).round().clamp(0., 255.) as u8;
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn make(f: f64, k2: f64) -> Frame {
        let mut a = [147; 52];
        a[..2].copy_from_slice(&((f * 32.) as u16).to_le_bytes());
        for j in 0..28 {
            let k: f64 = 1. / 0.00437;
            let hz = (70. + k) * ((10800. + k) / (70. + k)).powf(j as f64 / 27.) - k;
            let y = -12. - 9. * (hz / 300.).max(1.).log2()
                + k2 * (-0.5 * ((hz - 620.) / 190.).powi(2)).exp();
            a[4 + j] = ((y + 95.) * 2.).round().clamp(0., 255.) as u8;
        }
        a
    }
    fn contrast(m: &Frame, k: usize) -> f64 {
        let x = envelope(m);
        response(&x, hz(m) * k as f64).0 - response(&x, hz(m)).0
    }
    #[test]
    fn changes_the_melody_without_losing_the_second_partial_motion() {
        let a = [make(300., 1.8), make(300., -1.8)];
        let mut b = [make(342., -2.), make(342., -2.)];
        let saved = b;
        carry(&a, &mut b, super::super::energy, 1.);
        for i in 0..2 {
            assert_eq!(&b[i][..4], &saved[i][..4]);
            assert_eq!(&b[i][32..], &saved[i][32..]);
            assert!((contrast(&b[i], 2) - contrast(&a[i], 2)).abs() < 0.55);
            let loud = |r: &Frame| super::super::energy(&envelope(r), hz(r));
            assert!((loud(&b[i]) - loud(&saved[i])).abs() <= 0.251);
        }
        assert!(contrast(&b[0], 2) > contrast(&b[1], 2) + 2.);
    }
    #[test]
    fn leaves_unvoiced_and_identical_frames_and_bypass_alone() {
        let a = [make(0., 0.), make(350., 1.), make(290., -1.)];
        let mut b = [make(300., 2.), make(0., -4.), a[2]];
        let orig = b;
        carry(&a, &mut b, super::super::energy, 1.);
        assert_eq!(orig, b);
        let mut d = [make(345., 0.)];
        let saved = d;
        carry(&a[2..], &mut d, super::super::energy, 0.);
        assert_eq!(d, saved);
    }
}
