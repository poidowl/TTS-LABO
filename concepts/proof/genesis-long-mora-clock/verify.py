"""SMT contract for metadata-only partition of a long-vowel interval.
Does not prove acoustic identity or the production adapter until that adapter is tested.
"""
from z3 import Ints, If, Solver, sat, unsat, Or

def check(name, constraints, bad, expected):
    s = Solver()
    s.set(timeout=10000)
    s.add(*constraints, bad)
    result=s.check()
    print(f"{name}: {result}" + (f" {s.model()}" if result == sat else ""))
    assert result == expected

holds, old, station = Ints("holds old station")
check("old: one interval may represent three morae", [holds == 2, old == 1, station == 1+holds], old != station, sat)

lo, n, k, q, r, i, total = Ints("lo n k q r i total")
base=[lo>=0, k>=1, q>=2, r>=0, r<k, n==k*q+r,total>=lo+n]
def b(i): return lo+i*q+If(i<r,i,r)
left, right = b(i), b(i+1)
centre = left+(right-left)/2
check("new: exact start/end coverage", base, Or(b(0)!=lo,b(k)!=lo+n), unsat)
check("new: adjacent nonempty cells and centres strictly inside", base+[i>=0,i<k],Or(left<lo,right>lo+n,left>=centre,centre>=right,centre>=total),unsat)
check("new: later cell cannot begin before the earlier centre",base+[i>=0,i+1<k], b(i+1)<=centre, unsat)
# If each mapped mora needs a distinct start and interior centre, the total
# length of its non-overlapping intervals must be at least 2k. No inventing timestamps.
b0,b1,b2,b3,c0,c1,c2=Ints("b0 b1 b2 b3 c0 c1 c2")
check("too short: 5 frames cannot hold 3 distinct interior centres",
      [b0==0,b3==5], (b0<c0) & (c0<b1) & (b1<c1) & (c1<b2) & (b2<c2) & (c2<b3),unsat)
syllable_lo=Ints("syllable_lo")[0]
check("first centre follows the consonant onset",base+[syllable_lo>=0,syllable_lo<=lo,i==0],syllable_lo>=centre,unsat)
print("All SMT obligations passed. No waveform operations are part of the partition.")
