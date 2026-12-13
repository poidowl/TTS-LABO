//! Standalone resolver check for eight-bit circular phase knots.
//! Compile with rustc --edition=2021 --test phase_arc.rs.

/// One turn is 256 codes. The interval has four equal steps. Keep fractional
/// codes unwrapped for blending, and use the negative arc for a half-turn tie.
/// Applies only to phase, never to pitch, level, shimmer or noise.
pub fn phase_at(left: u8, right: u8, quarter: usize) -> f64 {
    assert!(quarter <= 4);
    let arc = right.wrapping_sub(left) as i8;
    left as f64 + arc as f64 * quarter as f64 / 4.
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpolation_may_wrap_before_blending() {
        let path = [0, 1, 2, 3, 4].map(|q| phase_at(250, 4, q).rem_euclid(256.));
        assert_eq!(path, [250., 252.5, 255., 1.5, 4.]);
        assert_eq!(phase_at(4, 250, 2).rem_euclid(256.), 255.);
        assert_eq!(phase_at(255, 1, 2), 256.);
        assert_eq!(phase_at(0, 128, 2), -64.);
        assert_eq!(phase_at(128, 0, 2), 64.);
    }

    #[test]
    fn every_pair_uses_the_short_arc_and_commutes_with_a_rotated_origin() {
        for left in 0..=255u8 {
            for right in 0..=255u8 {
                let step = (right as f64 - left as f64 + 128.).rem_euclid(256.) - 128.;
                for q in 0..=4 {
                    let a = phase_at(left, right, q);
                    assert_eq!(a, left as f64 + step * q as f64 / 4.);
                    // A rotation by one code generates every integer origin.
                    let b = phase_at(left.wrapping_add(1), right.wrapping_add(1), q);
                    assert_eq!((b - a - 1.).rem_euclid(256.), 0.);
                    if q == 4 {
                        assert_eq!(a.rem_euclid(256.), right as f64);
                    }
                }
            }
        }
    }

    #[test]
    #[should_panic]
    fn reject_a_step_beyond_the_segment() {
        phase_at(0, 1, 5);
    }
}
