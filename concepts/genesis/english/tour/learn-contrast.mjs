import { readFileSync, writeFileSync } from "node:fs";
import { learnContrast, validateContrast } from "../contrast.mjs";

const [out,...paths]=process.argv.slice(2);
if (!out || !paths.length) throw Error("Usage: learn-contrast.mjs out.json first.laws.json [other.laws.json ...]");
const table=learnContrast(paths.map(p => JSON.parse(readFileSync(p,"utf8"))));
validateContrast(table);
writeFileSync(out,JSON.stringify(table)+"\n",{flag:"wx",mode:0o600});
console.log(Object.keys(table.phones).length+" phone contrasts",table.fits.map(f => f.scale));
