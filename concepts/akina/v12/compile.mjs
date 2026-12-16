import { readFileSync, writeFileSync } from "node:fs";
import { compile } from "./engine/gestures.mjs";
import { loadAtlas } from "./engine/path.mjs";
import { boundaryExample } from "./boundary.mjs";
import { example } from "./example.mjs";

const args = process.argv.slice(2);
const contact = args[0] === "--contact";
if (contact) args.shift();
const localRows = args.at(-1) === "--local";
if (localRows) args.pop();
const [profile, src, dst, trace] = args;
if (!dst || args.length > 4)
  throw Error("node compile.mjs [--contact] PROFILE|--example|--boundary input.akina output.koe [trace.json] [--local]");
const atlas = profile === "--example" ? example()
  : profile === "--boundary" ? boundaryExample() : loadAtlas(profile);
const settings = JSON.parse(readFileSync(new URL("engine/settings.json", import.meta.url)));
const out = compile(readFileSync(src, "utf8"), atlas, { ...settings, localRows, contact });
writeFileSync(dst, out.koe, { flag: "wx" });
if (trace) writeFileSync(trace, JSON.stringify(out.trace, null, 2), { flag: "wx" });
console.log("FS01", out.rows, "rows,", out.koe.length, "bytes");
