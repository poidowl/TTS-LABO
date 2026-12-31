// Align letters to zero, one, or two consecutive phones. English stress
// labels are hidden during alignment, then restored from the input entry.
const PAIR_WEIGHT=0.01;
const SILENT_WEIGHT=0.22;
const SINGLE_WEIGHT=1;
const charId=c=>c.charCodeAt(0)-97;

export function align(entries, iterations=6) {
  // All segmentations compete during fitting, including silent letters.
  // Each row is a letter, each column a count of phones already emitted.
  // Forward × edge × backward gives one expected count. Only the final
  // pass commits to a segmentation (Viterbi, without stress in its cost).
  const symbols=new Map();
  const id=key=>{
    if (!symbols.has(key)) symbols.set(key,symbols.size);
    return symbols.get(key);
  };
  const empty=id("");
  const words=[];
  for (const [key,phones] of entries) {
    if (!/^[a-z]+$/.test(key) || key.length>48 || !phones.length || phones.length>2*key.length) continue;
    const base=phones.map(p=>p.replace(/[012]$/,""));
    const mono=base.map(id);
    const pairs=base.slice(1).map((p,i)=>id(base[i]+" "+p));
    words.push({key,phones,letters:[...key].map(charId),mono,pairs});
  }
  const n=symbols.size;
  const priors=Array(n);
  for (const [p,i] of symbols)
    priors[i]=i===empty ? SILENT_WEIGHT : p.includes(" ") ? PAIR_WEIGHT : SINGLE_WEIGHT;
  let cost=new Float64Array(n*26);
  for (let i=0;i<cost.length;i++) cost[i]=priors[i%n];
  if (!words.length) throw Error("No alignable English spellings");
  const slice=words.reduce((m,w)=>Math.max(m,w.phones.length+1),0);
  const cells=words.reduce((m,w)=>Math.max(m,(w.letters.length+1)*slice),0);
  const f=new Float64Array(cells), b=new Float64Array(cells);
  const back=new Uint8Array(cells);
  for (let round=0;round<=iterations;round++) {
    const best=round===iterations;
    const counts=new Float64Array(cost.length);
    for (const w of words) {
      const {letters,mono,pairs}=w, L=letters.length, P=mono.length;
      f.fill(0,0,(L+1)*slice);
      f[0]=1;
      for(let i=0;i<L;i++){
        const start=i*slice, col=n*letters[i];
        for(let j=Math.max(0,P-2*(L-i-1));j<=Math.min(2*(i+1),P);j++){
          const dst=start+slice+j;
          const c0=f[start+j]*cost[col];
          const c1=j>0?f[start+j-1]*cost[col+mono[j-1]]:0;
          const c2=j>1?f[start+j-2]*cost[col+pairs[j-2]]:0;
          if(best){
            f[dst]=Math.max(c0,c1,c2);
            back[dst]=f[dst]===c1?1:f[dst]===c0?0:2;
          } else f[dst]=c0+c1+c2;
        }
      }
      const total=f[L*slice+P];
      if (!(total>0 && Number.isFinite(1/total))) throw Error("Failed spelling alignment of "+w.key);
      if (best) {
        const result=[];
        let j=P;
        for(let i=L;i>0;i--){
          const width=back[i*slice+j];
          result[i-1]=w.phones.slice(j-width,j).join(" ");
          j-=width;
        }
        if(j!==0)throw Error("Alignment left phones unassigned");
        w.outputs=result;
        continue;
      }
      b.fill(0,0,(L+1)*slice);
      b[L*slice+P]=1/total;
      for(let i=L-1;i>=0;i--){
        const start=i*slice, col=n*letters[i];
        for(let j=Math.max(0,P-2*(L-i));j<=Math.min(2*i,P);j++){
          const from=start+j, right=from+slice;
          const c0=b[right]*cost[col];
          const c1=j<P?b[right+1]*cost[col+mono[j]]:0;
          const c2=j<P-1?b[right+2]*cost[col+pairs[j]]:0;
          b[from]=c0+c1+c2;
          const prefix=f[from];
          counts[col]+=prefix*c0;
          if(j<P)counts[col+mono[j]]+=prefix*c1;
          if(j<P-1)counts[col+pairs[j]]+=prefix*c2;
        }
      }
    }
    // Small pseudocounts keep rare phone alternatives reachable.
    if(!best)for (let i=0;i<cost.length;i+=n) {
      let sum=0;
      for(let j=0;j<n;j++){
        cost[i+j]=counts[i+j]+priors[j]*0.001;
        sum+=cost[i+j];
      }
      for(let j=0;j<n;j++) cost[i+j]/=sum;
    }
  }
  return words.map(({key,outputs})=>[key,outputs]);
}
