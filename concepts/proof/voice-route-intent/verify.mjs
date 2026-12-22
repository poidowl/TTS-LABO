// Voice-route intent vs deployment evidence; finite contract model, not the full Rust implementation.
// Baseline NiceBoat 09064c0: summit.rs::station_voice calls kokoro::selected only
// inside enable_fs01 && order == MaxiOrder::First. A legacy flag can hide an
// explicit Kokoro request. Source: https://github.com/poidowl/Nice_boat_period/blob/09064c0d0a8ea55adbf4a133f17ddcecd964b910/mini_bunshinkyoku/src/kuda/summit.rs#L949-L1024
// Candidate invariant: an explicitly requested DM02 ordinary MC line either
// runs DM02 or rejects; no MAXI/S14T/Summit fallback. Masked, other speakers,
// night English and offline paths are outside this selection.
// A successful Git sync is not evidence of the actual selected voice.
import assert from 'node:assert/strict';
const B=[false,true];
let eligible=0,oldCounterexamples=0,newCounterexamples=0;
for(const explicit of B)for(const legacyEnabled of B)for(const masked of B)
for(const nightEnglish of B)for(const live of B)for(const order of ['first','backup','off'])
for(const ready of B)for(const renderOK of B){
  const ordinary=live&&!masked&&!nightEnglish;
  // Abstract the old entry decision; don't claim the old engine was DM02.
  const oldOwns=ordinary&&legacyEnabled&&order==='first'&&explicit;
  const old=oldOwns?(ready&&renderOK?'selected':'reject'):'other';
  const next=ordinary&&explicit?(ready&&renderOK?'dm02':'reject'):'other';
  if(ordinary&&explicit){
    eligible++;
    if(old==='other') oldCounterexamples++;
    if(next==='other') newCounterexamples++;
  }
}
assert.equal(eligible,24); assert.equal(oldCounterexamples,20); assert.equal(newCounterexamples,0);
// Actual on-air acceptance must bind all dimensions of the user's request.
// ASR text/score is intentionally absent; never substitute subjective quality.
let evidenceCases=0,gitOnlyFalseSuccess=0,nSolutions=0;
for(const gitCurrent of B)for(const intendedCommit of B)for(const exactPair of B)
for(const routeMatches of B)for(const afterRequest of B)for(const airMatched of B){
  evidenceCases++;
  const actual=gitCurrent&&intendedCommit&&exactPair&&routeMatches&&afterRequest&&airMatched;
  if(gitCurrent&&!actual)gitOnlyFalseSuccess++;
  if(actual)nSolutions++;
}
assert.equal(evidenceCases,64);assert.equal(gitOnlyFalseSuccess,31);assert.equal(nSolutions,1);
console.log({eligible,oldCounterexamples,newCounterexamples,evidenceCases,gitOnlyFalseSuccess,nSolutions});
