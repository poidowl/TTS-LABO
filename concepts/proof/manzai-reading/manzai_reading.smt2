; Acceptance at the reading -> renderer boundary. The integer counts abstract
; the exact source substring and the ordered KUDA mora-window counts.
(set-logic QF_LIA)
(declare-const unresolved Bool)
(declare-const required Int)
(declare-const supplied Int)
(assert (and (>= required 0) (>= supplied 0)))
(define-fun accepted () Bool (and (not unresolved) (>= supplied required)))

; The original symptom was permitted by a line-level, non-empty check.
(push)
(declare-const nonempty Bool)
(assert (and nonempty (= required 1) (= supplied 0)))
(check-sat)
(pop)

; The new acceptance rule cannot succeed with known lost occurrences or
; unresolved input, for arbitrary non-negative counts, not only the fixture.
(push)
(assert accepted)
(assert (or unresolved (< supplied required)))
(check-sat)
(pop)

; Negative controls: complete alias and ordinary lines are still admissible.
(push)
(assert (and accepted (= required 1) (= supplied 1)))
(check-sat)
(pop)
(push)
(assert (and accepted (= required 0) (= supplied 0)))
(check-sat)
(pop)
