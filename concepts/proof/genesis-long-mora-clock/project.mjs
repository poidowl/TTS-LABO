// Candidate metadata-only partition. No speech samples are created, changed,
// resampled or discarded by this function.
export function partition(vowelLo, vowelHi, moraCount, initialLo = vowelLo) {
  if (![vowelLo,vowelHi,moraCount,initialLo].every(Number.isSafeInteger)
      || initialLo < 0 || initialLo > vowelLo || vowelHi <= vowelLo
      || moraCount < 1 || vowelHi-vowelLo < 2*moraCount)
    throw Error("MORA_CLOCK_CAPACITY");
  const n=vowelHi-vowelLo, q=Math.floor(n/moraCount), r=n%moraCount;
  const at=i=>vowelLo+i*q+Math.min(i,r);
  return Array.from({length:moraCount},(_,i)=> {
    const start=at(i), end=at(i+1);
    return [i===0?initialLo:start, start+Math.floor((end-start)/2), end];
  });
}
