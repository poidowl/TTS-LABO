//! Paired random draws for ablations of a sparse noise layer.
//!
//! Call block once per row, in time order, with a fixed reference mask.
//! Each active reference row owns N draws from the legacy sequence.
//! Each silent reference row owns N draws from a separate sequence.
//! Both streams advance according to the reference, even if a row is
//! removed in a trial. Only active trial rows produce values.
//!
//! This is an offline comparison aid. It requires the activity mask
//! before the edit and cannot correct changes in the time grid.

pub struct Draws<R> {
    primary: R,
    spare: R,
}

impl<R> Draws<R> {
    /// Use distinct, reproducible seeds. Keep both fixed across trials.
    pub fn new(primary: R, spare: R) -> Self {
        Self { primary, spare }
    }

    /// The callback must advance only the supplied generator, taking
    /// exactly one draw each time. N is the draw count for an active row.
    pub fn block<T, const N: usize>(
        &mut self,
        reference_on: bool,
        trial_on: bool,
        mut draw: impl FnMut(&mut R) -> T,
    ) -> Option<[T; N]> {
        let source = if reference_on {
            &mut self.primary
        } else {
            &mut self.spare
        };
        if trial_on {
            Some(std::array::from_fn(|_| draw(source)))
        } else {
            for _ in 0..N {
                let _ = draw(source);
            }
            None
        }
    }

    /// Continue a later layer at the unedited primary stream position.
    pub fn finish(self) -> R {
        self.primary
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The counter makes the exact position of every draw observable.
    fn next(c: &mut u32) -> u32 {
        let value = *c;
        *c += 1;
        value
    }

    fn run(reference: u8, trial: u8) -> (Vec<Option<[u32; 3]>>, u32) {
        let mut tape = Draws::new(0, 10_000);
        let rows = (0..5)
            .map(|i| tape.block(reference & (1 << i) != 0, trial & (1 << i) != 0, next))
            .collect();
        (rows, tape.finish())
    }

    #[test]
    fn all_five_row_masks_share_the_reference_clock() {
        for reference in 0u8..32 {
            for trial in 0u8..32 {
                let (rows, pos) = run(reference, trial);
                assert_eq!(pos, 3 * reference.count_ones());
                for (i, row) in rows.iter().enumerate() {
                    let flag = 1u8 << i;
                    let prior = (reference & (flag - 1)).count_ones();
                    let first = if reference & flag != 0 {
                        3 * prior
                    } else {
                        10_000 + 3 * (i as u32 - prior)
                    };
                    let expected = (trial & flag != 0).then_some([first, first + 1, first + 2]);
                    assert_eq!(*row, expected);
                }
            }
        }
    }

    #[test]
    fn earlier_insertions_do_not_reuse_later_samples() {
        let (a, end_a) = run(0b10010, 0b10110);
        let (b, end_b) = run(0b10010, 0b10111);
        assert_eq!(a[2], b[2]);
        assert_ne!(b[0], b[2]);
        assert_eq!(a[4], b[4]);
        assert_eq!(end_a, end_b);
    }

    #[test]
    fn later_edit_does_not_move_the_next_layer() {
        for active in [false, true] {
            let mut draws = Draws::new(0, 1000);
            let _: Option<[_; 255]> = draws.block(true, true, next);
            let _: Option<[_; 255]> = draws.block(false, active, next);
            assert_eq!(draws.finish(), 255);
        }
    }

    #[test]
    fn skipping_zeros_in_a_shared_stream_is_a_positive_control() {
        fn legacy(on: bool) -> u32 {
            let mut c = 0;
            if on {
                for _ in 0..255 {
                    next(&mut c);
                }
            }
            next(&mut c)
        }
        assert_eq!(legacy(true) - legacy(false), 255);
    }
}
