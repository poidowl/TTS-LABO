// Secondary diagnostic for scripted conversations only. Expand numeric
// spellings with the same rules on both sides. An invalid digit sequence
// must still count against a transcription, never quietly disappear.
import {readFileSync} from "node:fs";
import {numberWords,quantityPattern} from "../numbers.mjs";
import {pathToFileURL} from "node:url";

export function spokenText(text) {
  return text.replace(quantityPattern,s=>{
    try {return " "+numberWords(s.toLowerCase()).join(" ")+" ";}
    catch {return " "+s+" ";}
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  process.stdout.write(JSON.stringify(JSON.parse(readFileSync(0,"utf8")).map(spokenText)));
