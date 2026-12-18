; Isolate the acceptance predicate, not synthesis, phonetic quality, or Rust.
; Tokens: 1=シ, 2=ミュ, 3=キ, 4=ヤ, 5=ミ, 6=ユ, 7=キャ.
(set-logic QF_SLIA)
(define-fun expect () (Seq Int) (seq.++ (seq.unit 1) (seq.unit 2) (seq.unit 3) (seq.unit 4)))
(define-fun split-merge () (Seq Int) (seq.++ (seq.unit 1) (seq.unit 5) (seq.unit 6) (seq.unit 7)))
(define-fun observed-prefix () (Seq Int) (seq.++ (seq.unit 1) (seq.unit 2)))
(define-fun split-prefix () (Seq Int) (seq.++ (seq.unit 1) (seq.unit 5) (seq.unit 6)))
(define-fun old-ok ((want (Seq Int)) (got (Seq Int))) Bool (= (seq.len want) (seq.len got)))
(define-fun same-plan ((want (Seq Int)) (got (Seq Int))) Bool
  (and (old-ok want got) (= want got)))
; Observed production mismatch reduced to the affected prefix; old guard rejects.
(push)
(assert (old-ok observed-prefix split-prefix))
(check-sat) ; unsat
(pop)
; Synthetic counterexample. Split ミュ and merge キ・ヤ; total count stays equal.
(push)
(assert (old-ok expect split-merge))
(assert (distinct expect split-merge))
(check-sat) ; sat
(pop)
; General sequence invariant, with externally agreed canonical tokens.
(declare-const want (Seq Int))
(declare-const got (Seq Int))
(push)
(assert (same-plan want got))
(assert (distinct want got))
(check-sat) ; unsat
(pop)
; Correct explicit units pass, and intentional ミ・ユ is not treated as ミュ.
(push)
(assert (same-plan observed-prefix observed-prefix))
(check-sat) ; sat
(pop)
(push)
(assert (same-plan observed-prefix split-prefix))
(check-sat) ; unsat
(pop)
