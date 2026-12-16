; Two resolved vowels witnessed by the pinned production Rust code.
; First: no mapping from the shared token alone can satisfy both.
; Second: forwarding the resolved vowel satisfies the modeled five-vowel contract.
(set-logic ALL)
(declare-datatypes () ((Vowel A I U E O)))
(declare-datatypes () ((Mouth Rest VA VI VU VE VO)))
(declare-const hold_without_context Mouth)
(push)
(assert (= hold_without_context VE)) ; ねー
(assert (= hold_without_context VO)) ; のー, same literal ー
(check-sat) ; unsat
(pop)
(define-fun projected_mouth ((v Vowel)) Mouth
  (match v ((A VA) (I VI) (U VU) (E VE) (O VO))))
(declare-const previous Vowel)
(define-fun mouth_matches ((v Vowel) (m Mouth)) Bool
  (or (and (= v A) (= m VA))
      (and (= v I) (= m VI))
      (and (= v U) (= m VU))
      (and (= v E) (= m VE))
      (and (= v O) (= m VO))))
(assert (not (mouth_matches previous (projected_mouth previous))))
(check-sat) ; unsat
