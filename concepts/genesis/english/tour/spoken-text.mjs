// Secondary diagnostic for scripted conversations only. Expand numeric
// spellings with the same rules on both sides. An invalid digit sequence
// must still count against a transcription, never quietly disappear.
import {readFileSync} from "node:fs";
import {numberWords} from "../numbers.mjs";
import {pathToFileURL} from "node:url";

const quantity=/\d{1,2}:\d{2}(?![\d:])(?:[ \t]*[ap]\.?m\b\.?)?|(?:(?<!\w)-)?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:%|(?:st|nd|rd|th)\b)?/gi;
export function spokenText(text) {
  return text.replace(quantity,s=>{
    try {return " "+numberWords(s.toLowerCase()).join(" ")+" ";}
    catch {return " "+s+" ";}
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  process.stdout.write(JSON.stringify(JSON.parse(readFileSync(0,"utf8")).map(spokenText)));
