//! Noise timing probe for 24 kHz / 10 ms / 52-byte KOE1 rows.
//!
//! The marked variant is an explicit, in-memory convention only. Never
//! infer the convention from the bytes. An all-zero mark is valid data.
//! Supply the untrimmed noise stem before mixing and global level changes.
//! Runs with the Rust standard library. See air_window.py for the reference.

use std::f64::consts::PI;

const FRAME: usize = 240;
const HALF: usize = FRAME / 2;
const SIDE: usize = 24;
type Row = [u8; 52];
type Band = [f64; FRAME];

fn validate(rows: &[Row], x: &[f32]) -> Result<(), &'static str> {
    if x.is_empty() || x.len().div_ceil(FRAME) != rows.len() {
        return Err("expected one row per 240 mono samples");
    }
    // Keep headroom for addition, recombination and the final f32 cast.
    if x.iter()
        .any(|v| !v.is_finite() || v.abs() > f32::MAX / 128.)
    {
        return Err("expected finite audio in full-scale units");
    }
    Ok(())
}

fn unvoiced(r: &Row) -> bool {
    r[0] == 0 && r[1] == 0
}

// Symmetric 49-tap Hamming FIR, DC gain 1. Same delay compensation and
// zero extension as edge24.split(). Store one side including the centre.
fn kernel() -> [f64; SIDE + 1] {
    let cutoff = 2200. / 12000.;
    let mut taps = std::array::from_fn(|i| {
        if i == 0 {
            return cutoff;
        }
        let t = PI * i as f64;
        (t * cutoff).sin() / t * (0.54 + 0.46 * (t / SIDE as f64).cos())
    });
    let sum = taps[0] + 2. * taps[1..].iter().sum::<f64>();
    for t in &mut taps {
        *t /= sum;
    }
    taps
}

fn bands(x: &[f32], i: usize, h: &[f64; SIDE + 1]) -> [Band; 2] {
    let mut out = [[0.; FRAME]; 2];
    for j in 0..FRAME {
        let p = i * FRAME + j;
        let mut low = x[p] as f64 * h[0];
        for k in 1..=SIDE {
            let left = if p >= k { x[p - k] as f64 } else { 0. };
            let right = x.get(p + k).copied().unwrap_or(0.) as f64;
            low += (left + right) * h[k];
        }
        out[0][j] = low;
        out[1][j] = x[p] as f64 - low;
    }
    out
}

fn energy(b: &Band) -> [f64; 2] {
    std::array::from_fn(|part| {
        b[part * HALF..(part + 1) * HALF]
            .iter()
            .map(|z| z * z)
            .sum()
    })
}

/// Write the two energy shares to the unused body lane of complete
/// unvoiced rows. Leave partial rows alone. Check conflicts before writing.
pub fn mark(rows: &mut [Row], guide: &[f32]) -> Result<usize, &'static str> {
    validate(rows, guide)?;
    let full = &mut rows[..guide.len() / FRAME];
    if full.iter().any(|r| unvoiced(r) && r[4] != 0) {
        return Err("byte 4 is occupied");
    }
    let h = kernel();
    let mut count = 0;
    for (i, row) in full.iter_mut().enumerate() {
        if unvoiced(row) {
            let code = bands(guide, i, &h).map(|band| {
                let [l, r] = energy(&band);
                let floor = HALF as f64 * 1e-12;
                (15. * (l + floor) / ((l + floor) + (r + floor))).round_ties_even() as u8
            });
            row[4] = (code[0] << 4) | code[1];
            count += 1;
        }
    }
    Ok(count)
}

// In one half-frame the gain is 1 + w*(g-1). Its energy is a quadratic
// A*g*g + B*g + C. The end samples have zero weight and stay fixed.
fn balance(b: &mut Band, w: &[f64; HALF], total: f64, fraction: f64) {
    let mut terms = [[0.; 3]; 2];
    for (k, &v) in b.iter().enumerate() {
        let a = v * w[k % HALF];
        let c = v * (1. - w[k % HALF]);
        let t = &mut terms[k / HALF];
        t[0] += a * a;
        t[1] += 2. * a * c;
        t[2] += c * c;
    }
    let [lo, hi] = terms.map(|[a, b, c]| [c, 4. * a + 2. * b + c]);
    // Intersect the two feasible intervals, with g in [0, 2].
    let lower = lo[0].max(total - hi[1]);
    let upper = lo[1].min(total - hi[0]);
    let left = (fraction * total).max(lower).min(upper);
    for part in 0..2 {
        let [a, b1, c] = terms[part];
        let target = if part == 0 { left } else { total - left };
        let z = (target - c).max(0.);
        let d = b1 + (b1 * b1 + 4. * a * z).sqrt();
        let g = if d > 0. { (2. * z / d).min(2.) } else { 0. };
        for k in 1..HALF - 1 {
            b[part * HALF + k] *= 1. + w[k] * (g - 1.);
        }
    }
}

/// Explicit treatments. Even and Reversed are controls for the experiment.
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum Aim {
    Marked,
    Reversed,
    Even,
    /// Estimate the two shares from adjacent 12-band noise envelopes.
    /// This treatment needs no marked byte and never reads it.
    Neighbours,
    /// Freeze rows at steep high-band transitions, where a small change
    /// can expose a neighbouring peak without changing the peak itself.
    Interior,
}

fn target(rows: &[Row], i: usize, aim: Aim) -> [f64; 2] {
    if matches!(aim, Aim::Neighbours | Aim::Interior) {
        // With a log-linear power ramp, the difference between half-frame
        // centres spans 5/20 of the difference between adjacent row centres.
        // Byte units are 0.5 dB. The common -95 dB offset cancels.
        let power = |v: &[u8]| v.iter().map(|&x| 10f64.powf(x as f64 / 20.)).sum::<f64>();
        return [40..47, 47..52].map(|band| {
            let l = power(&rows[i - 1][band.clone()]);
            let r = power(&rows[i + 1][band]);
            1. / (1. + (r / l).sqrt().sqrt())
        });
    }
    if aim == Aim::Even {
        return [0.5; 2];
    }
    let code = rows[i][4];
    let shares = [(code >> 4) as f64 / 15., (code & 15) as f64 / 15.];
    if aim == Aim::Reversed {
        shares.map(|x| 1. - x)
    } else {
        shares
    }
}

// Reuse the existing 9 dB air-taper threshold. Inspect both directions
// as a quiet row can be the flank of a louder row on either side.
fn steep(rows: &[Row], i: usize) -> bool {
    let high = |r: &Row| r[47..52].iter().copied().max().unwrap();
    let here = high(&rows[i]);
    [i - 1, i + 1]
        .iter()
        .any(|&j| here.abs_diff(high(&rows[j])) > 18)
}

/// Move each eligible row partway towards the target. Return the number
/// eligible even at strength 0. Only use Marked/Reversed after mark().
pub fn redistribute(
    rows: &[Row],
    air: &mut [f32],
    strength: f64,
    aim: Aim,
) -> Result<usize, &'static str> {
    validate(rows, air)?;
    if !(0.0..=1.0).contains(&strength) {
        return Err("expected strength in [0, 1]");
    }
    let h = kernel();
    let w = std::array::from_fn(|j: usize| {
        let t = (j.min(HALF - 1 - j) as f64 / 12.).min(1.);
        (t * PI / 2.).sin().powi(2)
    });
    // Delay each write until the next candidate has read its original
    // 24-sample left margin. This needs one row of scratch space, even
    // for long utterances.
    let mut pending: Option<(usize, [f32; FRAME])> = None;
    let mut count = 0;
    for i in 2..(air.len() / FRAME).saturating_sub(2) {
        if !rows[i - 2..=i + 2].iter().all(unvoiced) {
            continue;
        }
        if aim == Aim::Interior && steep(rows, i) {
            continue;
        }
        let mut pair = bands(air, i, &h);
        if let Some((p, row)) = pending.take() {
            air[p..p + FRAME].copy_from_slice(&row);
        }
        let power = [energy(&pair[0]), energy(&pair[1])];
        if power.iter().any(|p| p[0] + p[1] <= FRAME as f64 * 1e-6) {
            continue;
        }
        count += 1;
        if strength == 0. {
            continue;
        }
        let fractions = target(rows, i, aim);
        for k in 0..2 {
            let total = power[k][0] + power[k][1];
            let old_share = power[k][0] / total;
            let share = old_share + strength * (fractions[k] - old_share);
            balance(&mut pair[k], &w, total, share);
        }
        let from = i * FRAME;
        let changed = std::array::from_fn(|j| {
            if j % HALF == 0 || j % HALF == HALF - 1 {
                air[from + j]
            } else {
                (pair[0][j] + pair[1][j]) as f32
            }
        });
        pending = Some((from, changed));
    }
    if let Some((p, row)) = pending {
        air[p..p + FRAME].copy_from_slice(&row);
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(n: usize) -> Vec<f32> {
        (0..n)
            .map(|i| {
                let t = i as f64 / 24000. * 2. * PI;
                (0.03 * (600. * t).sin() + 0.01 * (6200. * t).sin()) as f32
            })
            .collect()
    }

    #[test]
    fn only_complete_unvoiced_rows_are_writable() {
        let mut rows = [[0; 52]; 6];
        rows[1][1] = 5;
        rows[1][4] = 115;
        rows[5][4] = 7;
        let x = noise(5 * FRAME + 1);
        let original = rows;
        assert_eq!(mark(&mut rows, &x), Ok(4));
        for i in 0..6 {
            let mut expected = original[i];
            if i != 1 && i != 5 {
                assert_ne!(rows[i][4], 0);
                expected[4] = rows[i][4];
            }
            assert_eq!(rows[i], expected);
        }
    }

    #[test]
    fn validate_before_writing() {
        let mut rows = [[0; 52]; 8];
        rows[7][4] = 1;
        let mut x = noise(8 * FRAME);
        let original = rows;
        assert!(mark(&mut rows, &x).is_err());
        assert_eq!(rows, original);
        let old = x.clone();
        for strength in [f64::NAN, -0.1, 1.1] {
            assert!(redistribute(&rows, &mut x, strength, Aim::Marked).is_err());
            assert_eq!(x, old);
        }
        assert!(redistribute(&rows[..7], &mut x, 0.5, Aim::Even).is_err());
        assert!(mark(&mut rows, &[]).is_err());
        x[900] = f32::INFINITY;
        assert!(redistribute(&rows, &mut x, 0.5, Aim::Even).is_err());
    }

    #[test]
    fn skip_quiet_partial_and_pitch_boundaries() {
        let mut rows = [[0; 52]; 13];
        rows[5][0] = 5;
        let mut x = noise(12 * FRAME + 100);
        x[2 * FRAME - SIDE..3 * FRAME + SIDE].fill(0.);
        let old = x.clone();
        assert_eq!(redistribute(&rows, &mut x, 1., Aim::Marked), Ok(2));
        for (i, (a, b)) in x.chunks(FRAME).zip(old.chunks(FRAME)).enumerate() {
            assert_eq!(a != b, i == 8 || i == 9);
            for j in [0, 119, 120, 239] {
                if j < a.len() {
                    assert_eq!(a[j].to_bits(), b[j].to_bits());
                }
            }
        }
        for n in 1..=FRAME * 5 - 1 {
            let mut v = x[..n].to_vec();
            assert_eq!(
                redistribute(&rows[..n.div_ceil(FRAME)], &mut v, 1., Aim::Marked),
                Ok(0)
            );
        }
    }

    #[test]
    fn preserve_band_budgets_and_reverse_the_order() {
        let mut rows = [[0; 52]; 9];
        let old = noise(9 * FRAME);
        for r in &mut rows {
            r[4] = 0x3c;
        }
        let mut a = old.clone();
        let mut b = old.clone();
        let mut c = old.clone();
        assert_eq!(redistribute(&rows, &mut a, 0., Aim::Marked), Ok(5));
        assert_eq!(a, old);
        assert_eq!(redistribute(&rows, &mut a, 0.5, Aim::Marked), Ok(5));
        assert_eq!(redistribute(&rows, &mut b, 0.5, Aim::Reversed), Ok(5));
        for r in &mut rows {
            r[4] = 0xc3;
        }
        redistribute(&rows, &mut c, 0.5, Aim::Marked).unwrap();
        assert_eq!(b, c);
        for i in 2..7 {
            let h = kernel();
            for (j, band) in bands(&a, i, &h).iter().enumerate() {
                let p = energy(band);
                let q = energy(&bands(&old, i, &h)[j]);
                let first = p[0] / (p[0] + p[1]);
                assert!((first - [0.35, 0.65][j]).abs() < 0.01);
                // Re-filtering the recombined signal introduces slight leakage.
                assert!(((p[0] + p[1]) / (q[0] + q[1]) - 1.).abs() < 0.01);
            }
        }
        // A separate row, with its original neighbours, must give the
        // same samples. A recursive in-place FIR fails this check.
        for i in 2..7 {
            let mut one = old[(i - 2) * FRAME..(i + 3) * FRAME].to_vec();
            redistribute(&rows[..5], &mut one, 0.5, Aim::Marked).unwrap();
            assert_eq!(one[2 * FRAME..3 * FRAME], c[i * FRAME..(i + 1) * FRAME]);
        }
    }

    #[test]
    fn neighbours_need_no_mark_and_differ_by_band() {
        let mut rows = [[0; 52]; 5];
        rows[1][40..47].fill(80);
        rows[3][47..].fill(80);
        let q = target(&rows, 2, Aim::Neighbours);
        assert!((q[0] - 10. / 11.).abs() < 1e-12 && (q[1] - 1. / 11.).abs() < 1e-12);
        let mut x = noise(5 * FRAME);
        let mut y = x.clone();
        redistribute(&rows, &mut x, 1., Aim::Neighbours).unwrap();
        rows[2][4] = 0xff;
        redistribute(&rows, &mut y, 1., Aim::Neighbours).unwrap();
        assert_eq!(x, y);
        assert_eq!(target(&rows, 2, Aim::Even), [0.5; 2]);
    }

    #[test]
    fn preserve_both_sides_of_a_steep_transition() {
        let mut rows = [[0; 52]; 11];
        rows[4][50] = 22;
        rows[8][50] = 18;
        for i in 1..10 {
            assert_eq!(steep(&rows, i), (3..=5).contains(&i));
        }
        let mut mixed = noise(11 * FRAME);
        mixed[4 * FRAME..5 * FRAME]
            .iter_mut()
            .take(HALF)
            .for_each(|s| *s *= 0.45);
        let original = mixed.clone();
        let mut all = original.clone();
        assert_eq!(redistribute(&rows, &mut all, 1., Aim::Neighbours), Ok(7));
        assert_eq!(redistribute(&rows, &mut mixed, 1., Aim::Interior), Ok(4));
        assert_ne!(all[3 * FRAME..6 * FRAME], original[3 * FRAME..6 * FRAME]);
        for (k, cell) in mixed.chunks(FRAME).enumerate() {
            let from = k * FRAME;
            let reference = if (3..=5).contains(&k) {
                &original
            } else {
                &all
            };
            assert_eq!(cell, &reference[from..from + FRAME]);
        }
    }

    #[test]
    fn ignore_silence_and_reject_empty_input() {
        let rows = [[0; 52]; 5];
        let mut audio = vec![0.; FRAME * 5];
        assert_eq!(redistribute(&rows, &mut audio, 1., Aim::Interior), Ok(0));
        assert!(audio.iter().all(|&v| v == 0.));
        assert!(redistribute(&[], &mut [], 1., Aim::Interior).is_err());
    }
}
