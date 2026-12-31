// A small shared text format for the offline player and command line.
// Keep the exact displayed word and offsets, including punctuation.
export function parseConversation(input, {previous=[], japanese=false}={}) {
  const t = (en,ja)=>japanese ? ja : en;
  const lines=[];
  for (const [i,line] of input.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue;
    const match=line.trim().match(/^([ab])\s*[:：]\s*(.+)$/i);
    if (!match) throw Error(t("Start line "+(i+1)+" with A: or B: and add English text.",
      (i+1)+" 行目の先頭に A: または B: を付け、英文を書いてください。"));
    const speaker=match[1].toUpperCase(), text=match[2];
    const old=previous[lines.length];
    // Do not move a word edit when the surrounding script changes.
    lines.push(old?.text===text && old.speaker===speaker ? old : {speaker,text});
  }
  if (!lines.length || lines.length>40)
    throw Error(t("Write 1 to 40 lines.","1～40 行で書いてください。"));
  if (lines.some(l=>l.text.length>240) || lines.reduce((sum,l)=>sum+l.text.length,0)>2400)
    throw Error(t("Use up to 240 characters per line and 2,400 in total.","各行 240 文字以内、合計 2,400 文字以内で書いてください。"));
  return lines;
}

export const names = Object.freeze({A:"June", B:"Max"});

function stamp(ms) {
  const pad=(n,width=2)=>String(Math.floor(n)).padStart(width,"0");
  return pad(ms/3600000)+":"+pad(ms/60000%60)+":"+pad(ms/1000%60)+","+pad(ms%1000,3);
}

// One short caption per turn. For longer dialogue, split only at a
// synthesized word boundary and prefer the punctuation closest to it.
export function subtitles(turns) {
  const rows=[];
  for (const {speaker,text,words,startMs,endMs} of turns) {
    for (let lo=0;lo<words.length;) {
      const start=lo ? words[lo].offset : 0;
      const after=i=>i===words.length ? text.length : words[i].offset;
      let hi=lo+1, clause;
      while (hi<words.length && after(hi+1)-start<=64) {
        hi++;
        if (after(hi)-start>=30 && /[.,!?;:]\s*$/.test(text.slice(start,after(hi)))) clause=hi;
      }
      if (hi<words.length && clause) hi=clause;
      const begin=lo ? words[lo].startMs : startMs;
      const end=hi===words.length ? endMs : words[hi-1].endMs;
      const phrase=text.slice(start,after(hi)).trim().replace(/[\r\n]+/g," ");
      rows.push([String(rows.length+1),stamp(begin)+" --> "+stamp(end),names[speaker]+" — "+phrase].join("\r\n"));
      lo=hi;
    }
  }
  return "\uFEFF"+rows.join("\r\n\r\n")+"\r\n";
}

export function speechPlan(lines, turns, {acted=true,useContrast=false,motion=false,linking=false,pace="plain"}={}) {
  const plan={lines,acted,useContrast,...(motion ? {motion} : {}),...(linking ? {linking} : {}),pace,turns};
  // Preserve readable plans for short dialogues. Long timing and context
  // traces can exceed the player's import limit from indentation alone.
  const readable=JSON.stringify(plan,null,2);
  return readable.length>7*1024*1024 ? JSON.stringify(plan) : readable;
}
