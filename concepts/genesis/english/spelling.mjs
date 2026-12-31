// A right-to-left letter reader. It only proposes ARPAbet, so a proposal
// has the same score, speaker and renderer as a dictionary pronunciation.
const offsets = [-1, 1, -2, 2, -3, 3, -4, 4];
const vowels = "aeiouy";
const edge = "#";
const cls = c => c===edge ? "edge" : vowels.includes(c) ? "vowel" : "other";
const group = c => c===edge ? "edge" : vowels.includes(c) ? "vowel" :
  "lr".includes(c) ? "liquid" : "mn".includes(c) ? "nasal" :
  "bpkgtd".includes(c) ? "stop" : "other";
const suffix = /^(?:[a-z]{0,2})(?:tion|sion|ic|ics|ive|ous|ed|ing|ers?|es|al|ity|[aei]ly|ian|able|age|ist|ment)$/;
const relative = n => n<0 ? "left"+(-n) : "right"+n;
export const tests = [
  ...offsets.map(relative),
  "vowelGroupsRight","nextVowel","vowelGroupsLeft","priorVowel",
  "lettersThroughEnd","lettersBefore",
  ...offsets.slice(0,6).map(n=>relative(n)+"Type"),
  ...offsets.slice(0,4).map(n=>relative(n)+"Group"),
  "sameLeft","sameRight","stressToRight","nextSound","secondSound","nearSuffix",
];

function sound(s) {
  if (s===undefined) return "edge";
  if (s==="") return "silent";
  if (/[012]$/.test(s)) return "vowel"+s.at(-1);
  if (s==="R" || s==="L") return "liquid";
  if (["N","M","NG"].includes(s)) return "nasal";
  if (s==="W" || s==="Y") return "glide";
  if (["S","Z","SH","ZH"].includes(s)) return "sibilant";
  return "other";
}

function letters(key,i) {
  const a=offsets.map(n=>key[i+n] ?? edge);
  for (const direction of [1,-1]) {
    let count=0, seen=false, first=edge;
    for (let j=i+direction; j>=0 && j<key.length; j+=direction) {
      const vowel=vowels.includes(key[j]);
      if (vowel && !seen) {
        if (!count) first=key[j];
        count++;
      }
      seen=vowel;
    }
    a.push(Math.min(4,count),first);
  }
  a.push(Math.min(5,key.length-i), Math.min(5,i));
  for (let j=0; j<6; j++) a.push(cls(a[j]));
  for (let j=0; j<4; j++) a.push(group(a[j]));
  a.push(key[i]===key[i-1],key[i]===key[i+1]);
  return a;
}

export function features(key,i,stressed,right,second) {
  return [...letters(key,i),stressed,sound(right),sound(second),suffix.test(key.slice(i+1))];
}

function compile(node, depth, validPhone) {
  if (depth>36 || !node || typeof node!=="object") throw Error("Invalid spelling rule");
  if (Array.isArray(node)) {
    if (!node.length || node.length>4) throw Error("Invalid spelling choices");
    let sum=0;
    const alternatives=node.map(pair=>{
      if (!Array.isArray(pair) || pair.length!==2) throw Error("Invalid spelling choice");
      const [unit,penalty]=pair;
      const phones=unit==="" ? [] : typeof unit==="string" ? unit.split(" ") : [null];
      if (phones.length>2 || !phones.every(p=>typeof p==="string" && validPhone(p)) ||
          !Number.isInteger(penalty) || penalty<0 || penalty>22)
        throw Error("Invalid pronunciation in spelling rule");
      sum+=2**(-penalty/4);
      return {unit,penalty,primary:phones.filter(p=>p.endsWith("1")).length};
    });
    return {alternatives,normal:4*Math.log2(sum)};
  }
  const index=tests.indexOf(node.test);
  if (index<0 || !["boolean","number","string"].includes(typeof node.is))
    throw Error("Invalid spelling question");
  return {index, value:node.is, yes:compile(node.yes,depth+1,validPhone), no:compile(node.no,depth+1,validPhone)};
}

function follow(rule, a, trace) {
  while(!rule.alternatives) {
    const {index,value}=rule;
    if (trace) trace.push({test:tests[index],is:value,actual:a[index]});
    rule=a[index]===value ? rule.yes : rule.no;
  }
  return rule;
}

// The two following output classes and the stress bit are sufficient to
// merge hypotheses. Retain the sixteen cheapest states at each letter.
function pronounce(roots,key) {
  if (!/^[a-z]{1,48}$/.test(key)) return null;
  let paths=[{cost:0,units:[],stressed:false}];
  for (let i=key.length-1; i>=0; i--) {
    const rule=roots[key[i]];
    if (!rule) return null;
    const best=new Map();
    for (const path of paths) {
      const {stressed,units}=path;
      const a=features(key,i,stressed,units[i+1],units[i+2]);
      const leaf=follow(rule,a);
      for (const {unit,penalty,primary} of leaf.alternatives) {
        if (primary+Number(stressed)>1) continue;
        const has=stressed || primary===1;
        const state=sound(unit)+"/"+sound(units[i+1])+"/"+has;
        const cost=path.cost+leaf.normal+penalty;
        if (best.has(state) && best.get(state).cost<=cost) continue;
        const out=units.slice();
        out[i]=unit;
        best.set(state,{cost,units:out,stressed:has});
      }
    }
    paths=[...best.values()].sort((a,b)=>a.cost-b.cost).slice(0,16);
  }
  const chosen=paths.find(p=>p.stressed);
  if (!chosen) return null;
  const {units}=chosen;
  const letters=units.map((unit,i)=>{
    const tests=[];
    const a=features(key,i,units.slice(i+1).some(x=>x.includes("1")),units[i+1],units[i+2]);
    const leaf=follow(roots[key[i]],a,tests);
    const choices=leaf.alternatives.map(({unit,penalty})=>[unit,penalty]);
    return {letter:key[i],unit,tests,choices};
  });
  return {phones:units.filter(Boolean).join(" ").split(" "),letters};
}

// Compile once when reading the JSON file. Validate even unused branches.
export function compileSpelling(data,validPhone) {
  if (!data || data.version!=="english-spelling-1" || !data.rules ||
      Array.isArray(data.rules) || typeof data.rules!=="object" || !Object.keys(data.rules).length)
    throw Error("Invalid English spelling rules");
  const roots=Object.create(null);
  for (const [letter,rule] of Object.entries(data.rules)) {
    if (!/^[a-z]$/.test(letter)) throw Error("Unexpected spelling root");
    roots[letter]=compile(rule,0,validPhone);
  }
  return key=>pronounce(roots,key);
}
