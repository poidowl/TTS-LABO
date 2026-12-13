//! Lab-only reading of byte 3 on a continuous voiced run.
//!
//! Keep the caller's clock, eased random disturbance and seed. The
//! caller supplies a *dimensionless* disturbance centred on zero. Only
//! its depth changes. Do not pass the full gain (1 + disturbance).
//!
//! This is a compatibility experiment. The 18 anchor is specific to a
//! writer that emits 18 in its calibration pass. It is not a KOE1 rule.

const HOP: usize = 240;
const DEFAULT: f64 = 18.;

/// Sample index relative to this voiced run, with a knot at each row's
/// centre. Extend both endpoint values. Leave empty runs untouched.
pub fn modulate(rows: &[[u8; 52]], sample: usize, eased: f64) -> f64 {
    if rows.is_empty() {
        return eased;
    }
    let u = ((sample as f64 + 0.5) / HOP as f64 - 0.5).clamp(0., (rows.len() - 1) as f64);
    let i = u as usize;
    let j = (i + 1).min(rows.len() - 1);
    let left = rows[i][3] as f64;
    let right = rows[j][3] as f64;
    let code = left + (right - left) * (u - i as f64);
    eased * (code / DEFAULT)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(code: u8) -> [u8; 52] {
        let mut r = [0; 52];
        r[1] = 25;
        r[3] = code;
        r
    }

    #[test]
    fn neutral_is_bit_exact_including_signed_zero() {
        let run = [row(18); 7];
        for j in 0..run.len() * HOP {
            for value in [-0.012, -0., 0., 0.00345, 0.012] {
                assert_eq!(modulate(&run, j, value).to_bits(), value.to_bits());
            }
        }
        assert_eq!(modulate(&[], 0, 0.005), 0.005);
    }

    #[test]
    fn constant_codes_retain_the_caller_clock() {
        for q in 0..=255 {
            for w in [-0.012, 0.009] {
                let x = modulate(&[row(q)], 0, w);
                assert_eq!(x, w * (q as f64 / 18.));
                assert!(x.abs() <= 0.171);
            }
        }
    }

    #[test]
    fn motion_is_local_and_ignores_other_lanes() {
        let mut run = [row(18); 5];
        run[2][3] = 36;
        for i in 0..run.len() * HOP {
            let value = modulate(&run, i, 0.012);
            assert_eq!(value > 0.012, (360..840).contains(&i));
            assert!((value - modulate(&run, 1199 - i, 0.012)).abs() < 1e-15);
            let mut changed = run;
            for lane in 0..52 {
                if lane != 3 {
                    changed[2][lane] ^= 0x55;
                }
            }
            assert_eq!(value, modulate(&changed, i, 0.012));
        }
    }

    #[test]
    fn adjacent_endpoints_clamp_without_a_jump() {
        let run = [row(0), row(36)];
        assert_eq!(modulate(&run, 0, 0.01), 0.);
        assert_eq!(modulate(&run, 479, 0.01), 0.02);
        let v = (0..2 * HOP)
            .map(|i| modulate(&run, i, 0.01))
            .collect::<Vec<_>>();
        assert!(v
            .windows(2)
            .all(|p| (0.0..0.000084).contains(&(p[1] - p[0]))));
    }
}
