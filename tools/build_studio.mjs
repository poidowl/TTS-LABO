#!/usr/bin/env node
/**
 * tools/build_studio.mjs — Builds standalone GitHub Pages single-file legacy-studio.html from src/
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PD_REF } from "../src/filter1d.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function wrapIife(name, code, exportsExpr) {
  const clean = code
    .replace(/^#!\/usr\/bin\/env node\s*/m, "")
    .replace(/^export\s+(const|let|var|function|async\s+function)\s+/gm, "$1 ")
    .replace(/<\/script/gi, "<\\/script");
  return `const ${name} = (() => {\n${clean}\nreturn ${exportsExpr};\n})();\n`;
}

const kudaRaw = fs.readFileSync(path.join(ROOT, "src/engines/kuda.mjs"), "utf8");
const hikkRaw = fs.readFileSync(path.join(ROOT, "src/engines/hikkoshi.mjs"), "utf8");
const kusaRaw = fs.readFileSync(path.join(ROOT, "src/engines/hitofude.mjs"), "utf8");

const bundle = [
  wrapIife("EngineKuda", kudaRaw, "{ synthKuda, encodeWav, KUDA_PRESETS }"),
  wrapIife("EngineHikkoshi", hikkRaw, "{ synthesize, PRESETS }"),
  wrapIife("EngineKusanagi", kusaRaw, "{ makeHitofude, PRESETS, SR }"),
].join("\n");

let tpl = fs.readFileSync(path.join(__dirname, "studio_template.html"), "utf8");
tpl = tpl
  .replace("/* __INJECT_PD_REF__ */", () => `const PD_REF = ${JSON.stringify(PD_REF)};`)
  .replace("/* __INJECT_PARENT_ENGINES__ */", () => bundle);

const outFile = path.join(ROOT, "legacy-studio.html");
fs.writeFileSync(outFile, tpl);
console.log(`Built ${outFile} (${(Buffer.byteLength(tpl) / 1024).toFixed(1)} KB)`);
