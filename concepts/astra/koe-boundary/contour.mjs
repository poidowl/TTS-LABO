// Conservative second pass on a voiced pitch track in Hz. Offline use only.
// A candidate requires voiced flanks, a short near-integer division AND
// evidence from the original PCM. Do not run this on a .koe without the PCM.
export function propose(pcm, sr, hop, track) {
  const out = Float64Array.from(track), changes = [];
  const maxGap = Math.floor(.050 * sr / hop);
  const absOct = (a,b) => Math.abs(Math.log2(a/b));
  // Estimate an isolated line with a symmetric Hann window. Power is referred
  // to total window-weighted mean square. These scores are not probabilities.
  function line(center, f, half) {
    let x=0, y=0, den=0, norm=0;
    for (let t=-half; t<=half; t++) {
      const w = .5 + .5*Math.cos(Math.PI*t/half);
      const v = pcm[center+t], a = 2*Math.PI*t*f/sr;
      x += w*v*Math.cos(a);
      y += w*v*Math.sin(a);
      norm += w;
      den += w*v*v;
    }
    return {power:2*(x*x+y*y) / Math.max(1e-20, den*norm), angle:Math.atan2(y,x)};
  }
  function tryGap(i, end) {
    const a=track[i-1], b=track[end];
    if (!(a>0 && b>0) || absOct(a,b) > .30) return;
    const proposal = [];
    const wrap = a => Math.atan2(Math.sin(a),Math.cos(a));
    for(let k=i; k<end; k++) {
      const low = track[k];
      if (!(low>0)) return;
      const expected = a * (b/a)**((k-i+1)/(end-i+1));
      const multiple = Math.round(expected/low);
      const high = multiple*low;
      if (multiple<2 || multiple>3 || high>650 || absOct(high,expected)>.12) return;
      const center=k*hop+(hop>>1), half=Math.round(2*sr/low);
      if (center<half || center+half>=pcm.length) return;
      const original = line(center,low,half).power;
      const candidate = line(center,high,half).power;
      if (candidate<.12 || original>.02 || original>.08*candidate) return;
      // Veto missing-fundamental notes if the lower lattice has strong
      // independent support from a partial the proposed lattice loses.
      let other=0;
      for (let h=2; h<=12 && h*low<.47*sr; h++) {
        if (h%multiple === 0) continue;
        const power = line(center,h*low,half).power;
        other = Math.max(other,power);
        if (power < .04) continue;
        // An out-of-grid component moving in step with the proposed pitch
        // supports genuine period multiplication, even with an absent H1.
        const shift = Math.round(.5*sr/low);
        if (center<half+shift || center+half+shift>=pcm.length) return;
        function phaseAdvance(freq) {
          const a = line(center-shift,freq,half).angle;
          const b = line(center+shift,freq,half).angle;
          return wrap(b-a-4*Math.PI*freq*shift/sr);
        }
        if (Math.abs(wrap(phaseAdvance(h*low)-h/multiple*phaseAdvance(high))) < .25) return;
      }
      if (other>.20) return;
      proposal.push({index:k,multiple,low,high,original,candidate,other});
    }
    return proposal;
  }
  for(let i=1; i<track.length-1; i++) {
    if (!(track[i]>0 && track[i-1] > 1.6*track[i])) continue;
    for(let e=i+1; e<=i+maxGap && e<track.length; e++) {
      if (!(track[e]>0)) break;
      if (track[e] < .72*track[i-1]) continue;
      const group=tryGap(i,e);
      if(group) {
        for(const row of group) out[row.index]=row.high;
        changes.push(...group);
        i=e-1;
      }
      break;
    }
  }
  return {track:out,changes};
}
