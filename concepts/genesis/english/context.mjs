// Local, audible alternatives. A reader does not infer a whole sentence
// parse from one ending. Stop at a punctuation boundary and keep the cue
// that selected a variant in the word trace.
const pairs = {
  record: ["R EH1 K ER0 D", "R IH0 K AO1 R D"],
  present:["P R EH1 Z AH0 N T", "P R IH0 Z EH1 N T"],
  object: ["AA1 B JH EH0 K T", "AH0 B JH EH1 K T"],
  project:["P R AA1 JH EH0 K T", "P R AH0 JH EH1 K T"],
  permit: ["P ER1 M IH2 T", "P ER0 M IH1 T"],
  use:    ["Y UW1 S", "Y UW1 Z"],
  close:  ["K L OW1 S", "K L OW1 Z"],
  wind:   ["W IH1 N D", "W AY1 N D"],
};
const other = {
  read: ["R IY1 D", "R EH1 D"],
  live: ["L IH1 V", "L AY1 V"],
  lives: ["L IH1 V Z", "L AY1 V Z"],
  lead: ["L IY1 D", "L EH1 D"],
  tear: ["T IH1 R", "T EH1 R"],
  bass: ["B EY1 S", "B AE1 S"],
  minute: ["M IH1 N AH0 T", "M AY0 N UW1 T"],
};
export const ambiguous = key => Object.hasOwn(pairs,key) || Object.hasOwn(other,key);

/** Pronunciation choices for the inspector come from the reader itself. */
export function readingOptions(word) {
  const key=word.toLowerCase();
  if (!ambiguous(key)) return [];
  return [...(pairs[key] ?? other[key])];
}
const subject = /^(?:i|we|you|they|it|he|she|someone|everyone|anyone|who)$/;
const base = /^(?:can|could|will|would|should|must|might|may|shall|do|does|did|can't|couldn't|won't|wouldn't|shouldn't|mustn't|don't|doesn't|didn't)$/;
const modifier = /^(?:usually|normally|predominantly|often|sometimes|generally|recently|frequently|readily|probably|widely|hardly|barely|soon|just|ever|never|already|really|still|also|not|please|even|actually|only|always|quickly)$/;
const article = /^(?:a|an|the|some|this|that|his|her|my|our|their|your|its|no|any|each|every|another)$/;
const copula = /^(?:am|is|are|was|were|it's|that's|we're|i'm|you're|they're|he's|she's)$/;

export function localReading(tokens,i) {
  const {key}=tokens[i];
  if (!ambiguous(key)) return null;
  const before=[], after=[];
  for (let j=i-1; j>=0 && !tokens[j].after && before.length<5; j--) before.push(tokens[j].key);
  for (let j=i+1; j<tokens.length && !tokens[j-1].after && after.length<6; j++) after.push(tokens[j].key);
  const [prev="",prev2=""]=before, [next="",next2=""]=after;
  // An adverb may separate an auxiliary from its verb. Do not discard
  // arbitrary -ly words here (family, assembly, ally, ...).
  const governed=before.filter(k=>!modifier.test(k));
  const [left="",second=""]=governed;
  const bare=base.test(left) || left==="to" || left==="let's" ||
    subject.test(left) && base.test(second);
  const directive=(!left || prev==="please") &&
    (article.test(next) || /^(?:it|me|us|them|him|up|down|off|on|out|yourself|now)$/.test(next));
  const verb=bare || directive || /^(?:i|we|you|they|please|i'll|we'll|you'll|they'll|he'll|she'll)$/.test(left);
  const pick=(phones,cue)=>({phones:phones.split(" "),cue});
  if (key==="read") {
    if (next==="only" && !bare && !subject.test(left) && !copula.test(left) && !/^(?:have|has|had)$/.test(left))
      return pick(other.read[0],"compound");
    // An auxiliary selects the base form, even in a question about yesterday.
    if (bare || directive || /^(?:i'll|we'll|you'll|they'll|he'll|she'll)$/.test(left))
      return pick(other.read[0],"base form");
    const perfect=/^(?:have|has|had|i've|we've|they've|you've|he's|she's|it's|i'd|you'd|they'd|haven't|hasn't|hadn't)$/;
    if (perfect.test(left) || subject.test(left) && perfect.test(second) || copula.test(left) ||
        /^(?:be|been|being|well|much)$/.test(left) ||
        /^(?:be|been|being|is|are|was|were)$/.test(second) && /ly$/.test(left))
      return pick(other.read[1],"past participle");
    // In ordinary indicative English *she reads* carries -s in the
    // present. Bare *read* with a singular subject supplies a past cue.
    // A mandative clause still allows "I suggest that he read it".
    if (/^(?:he|she|it)$/.test(left) && !/^(?:that|let|help|watch|saw|heard)$/.test(second))
      return pick(other.read[1],"singular past");
    if (before.includes("yesterday") || prev==="already" ||
        after.some((k,j)=>k==="yesterday" || k==="ago" ||
          k==="last" && /^(?:night|week|month|year|summer|winter)$/.test(after[j+1])))
      return pick(other.read[1],"past time");
    return pick(other.read[0],"present default");
  }
  if (key==="live") {
    const broadcast=/^(?:go|going|went|broadcast|aired|filmed|recorded|performed|played|playing|stream|streaming|watch|watching|televised)$/.test(left);
    const show=/^(?:shows?|concerts?|music|broadcasts?|streams?|radio|audiences?|recordings?|performances?|onstage|albums?|versions?|videos?|television|tv|events?|action|bands?|audio|streaming|dates?|chat|matches|animals?|fish|birds?|wire|feeds?|footage|news)$/.test(next);
    if (bare && !show) return pick(other.live[0],"base form");
    if (subject.test(left) && (next==="on" || next==="in") && !copula.test(second))
      return pick(other.live[0],"verb default");
    const adj=copula.test(left) || left==="be" || left==="been" || subject.test(left) && copula.test(second) ||
      article.test(left) || broadcast || show || next==="on" && /^(?:tv|television|radio)$/.test(next2);
    return adj ? pick(other.live[1],"live broadcast or adjective") : pick(other.live[0],"verb default");
  }
  if (key==="lives") {
    const plural=article.test(prev) || /^\d+$/.test(prev) ||
      /^(?:many|two|three|four|five|six|seven|eight|nine|ten|saves?|saved|saving|lost|cost|people's|precious|extra|innocent|unlimited|other|active|several|more|both|long|short)$/.test(prev) ||
      article.test(prev2) && /^(?:whole|entire|daily|private|personal|own|normal|professional|social|busy)$/.test(prev) ||
      prev==="family" && /^(?:their|our|your)$/.test(prev2) ||
      /^(?:of|are|were|have|matter)$/.test(next);
    return plural ? pick(other.lives[1],"plural noun") : pick(other.lives[0],"verb default");
  }
  if (key==="lead") {
    if (/^(?:singers?|roles?|guitar|actor|actress|vocalist|part|guitarist)$/.test(next))
      return pick(other.lead[0],"guide or front");
    const metal=/^(?:pencil|metal|molten|pure|contains?|containing|poisonous|toxic|smelted|zinc|copper)$/.test(prev);
    const substance=/^(?:pipes?|paint|pencils?|poisoning|bullets?|metal|weights?|balloon|batter(?:y|ies)|miners?|mines?|mining|ore|pellets?|oxide|sulfide|content|levels?|exposure|dust|solder|glass|free)$/.test(next);
    const compound=prev==="of" && /^(?:made|full|free|piece|bar|lump|compounds?|production|deposits?|use|amounts?|traces?|extraction|tons?)$/.test(prev2);
    const element=!article.test(prev) && !bare && /^(?:is|has|was|can|tends)$/.test(next) &&
      (!prev || /^(?:and|of|while|containing|with)$/.test(prev));
    if (substance || compound || element || metal)
      return pick(other.lead[1],"material");
    return pick(other.lead[0],"guide or front");
  }
  if (key==="tear") {
    if (/^(?:eye|eyes|cheek|cry|shed|single|wipe|wiped)$/.test(prev) ||
        /^(?:rolled|fell|ran|drop|drops|duct|gas)$/.test(next) ||
        article.test(prev) && /^(?:in|from)$/.test(next) && /^(?:my|your|her|his|the)$/.test(next2)
          && /^(?:eye|eyes)$/.test(after[2]))
      return pick(other.tear[0],"eye");
    if (verb || /^(?:apart|off|down|out|open|into|up)$/.test(next)) return pick(other.tear[1],"rip");
    return null;
  }
  if (key==="bass") {
    if (/^(?:players?|guitars?|drum|line|voice|singer|notes?|part|clef|amp|solo|vocals|strings?|section)$/.test(next))
      return pick(other.bass[0],"music");
    // A comma in a list of fish should not hide the adjacent species.
    const fish=/^(?:sea|striped|catch|caught|catching|fresh|grilled|black|white|spotted|largemouth|smallmouth|carp|salmon|trout|cod|catfish|fishing|fried|cook|cooked|eat|ate|baked|served|fish|pond|lake|fillet|bluegill|pike)$/;
    const previous=tokens[i-1], upcoming=tokens[i+1];
    if (fish.test(prev) || fish.test(next) ||
        previous?.after==="," && fish.test(previous.key) ||
        tokens[i].after==="," && fish.test(upcoming?.key))
      return pick(other.bass[1],"fish");
    if (/^(?:play|plays|playing|electric|upright|double|sing|sings|deep|loud|on)$/.test(prev))
      return pick(other.bass[0],"music");
    return pick(other.bass[0],"music default");
  }
  if (key==="minute") {
    const tiny=/^(?:details?|differences?|particles?|amounts?|changes?|fractions?|quantities|quantity|concentrations?|traces?|organisms?|snails?|crystals?|specks?|cells?|insects?|teeth|features?|glands?|fossils?|variations?)$/.test(next);
    if ((tiny || next==="sea" && /^snails?$/.test(next2)) &&
        !/^(?:one|two|three|four|five|ten|fifteen|twenty|thirty|sixty|last|every|per|\d+)$/.test(prev))
      return pick(other.minute[1],"very small");
    return pick(other.minute[0],"time unit");
  }
  const [noun,action]=pairs[key];
  if (key==="close" && /^(?:the|a|its|their)$/.test(prev) &&
      (!next || next==="of")) return pick(action,"end of a period");
  if (key==="close" && (/^(?:to|enough|by|friend|friends|call|range|relative|look|finish|together)$/.test(next) ||
      /^(?:come|get|look|stay|keep|stand|sit|feel)$/.test(left)
      || /^(?:too|very|so|how|pretty|quite|as|that)$/.test(prev) || copula.test(left) ||
        subject.test(left) && copula.test(second)))
    return pick(noun,"near");
  if (key==="wind" && (article.test(prev) || /^(?:cold|strong|warm|north|south|east|west|chilly|high|light|fresh|against)$/.test(prev)))
    return pick(noun,"moving air");
  if (key==="use" && left==="to" && /^(?:put|puts|putting|brought)$/.test(second==="it" || second==="them" ? governed[2] : second))
    return pick(noun,"noun");
  if (key==="use" && (/^(?:in|of|for|any|no|good|make|made|great|little|much|some|the|a|common|what|whose|regular)$/.test(prev)
     || next==="of")) return pick(noun,"noun");
  if (key==="object" && next==="to" && !article.test(prev)) return pick(action,"object to");
  // Plural subjects and relative clauses supply another base-form
  // environment even without a modal, especially in "people use ...".
  if ((key==="use" || key==="permit") && (!article.test(left) || left==="that" && /s$/.test(second)) &&
      (/^(?:who|which|that|people|children|men|women|staff|police)$/.test(left) ||
       /^[a-z]{3,}s$/.test(left) && !/(?:ss|ous|ics|is|us|was|his|has)$/.test(left)) &&
      next!=="of" && !/^(?:is|was|has|fees?|office|applications?|number|expires?|holders?)$/.test(next))
    return pick(action,"plural or relative clause");
  if (verb || key==="wind" && (/^(?:up|down)$/.test(next) || next2==="way" && article.test(next))) return pick(action,"verb cue");
  return pick(noun,"noun or adjective default");
}
