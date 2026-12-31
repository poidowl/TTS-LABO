import { readFileSync, writeFileSync } from "node:fs";
import { learnContrast, validateContrast } from "../contrast.mjs";

const args=process.argv.slice(2);
const contour=args[0]==="--contour";
if (contour) args.shift();
const [out,...paths]=args;
if (!out || !paths.length) throw Error("Usage: learn-contrast.mjs [--contour] out.json first.laws.json [other.laws.json ...]");
const table=learnContrast(paths.map(p => JSON.parse(readFileSync(p,"utf8"))),{contour});
validateContrast(table);
writeFileSync(out,JSON.stringify(table)+"\n",{flag:"wx",mode:0o600});
console.log(Object.keys(table.phones).length+" phone contrasts",table.fits.map(f => f.scale));
