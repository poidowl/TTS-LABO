// Separate by spelling family proxy. A shared four-letter prefix never
// crosses the partition, although some related words can have different prefixes.
import { createHash } from "node:crypto";
import { parseCMU } from "../words.mjs";

export function partition(text) {
  const sets={train:new Map(),dev:new Map(),test:new Map()};
  for(const [word,phones] of parseCMU(text)){
    if(!/^[a-z]+$/.test(word))continue;
    const fold=createHash("sha256").update("genesis-en-20261231/"+word.slice(0,4))
      .digest().readUInt32BE()%10;
    sets[fold===0?"test":fold===1?"dev":"train"].set(word,phones);
  }
  return sets;
}

export function digest(entries){
  const hash=createHash("sha256");
  for(const [word,phones] of entries) hash.update(word+" "+phones.join(" ")+"\n");
  return hash.digest("hex");
}
