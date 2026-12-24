// Only the bundling step needs esbuild. Use a local, pinned binary.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const target = process.argv[3];
const dir = fileURLToPath(new URL(target === "--kokoro" ? "../kokoro/" : target === "--fluency" ? "../fluency/" : ".", import.meta.url));
const bundle = execFileSync(process.env.ESBUILD ?? "esbuild", [
  "desk.mjs", "--bundle", "--platform=browser", "--target=es2023", "--format=iife", "--minify",
], { cwd: dir });
const data = gzipSync(bundle, { level: 9 }).toString("base64");
const license = readFileSync(dir + "../../../LICENSE","utf8");
const html = readFileSync(dir + "desk.html","utf8");
const loader = `<!--\n${license}\n-->
<script>
(async()=>{
 const payload = Uint8Array.from(atob("${data}"), c=>c.charCodeAt(0));
 const stream = new Blob([payload]).stream().pipeThrough(new DecompressionStream("gzip"));
 const script = document.createElement("script");
 script.textContent = await new Response(stream).text();
 document.body.append(script);
})().catch(() => {document.getElementById("status").textContent="新しいChromeかSafariで開いてください。";});
</script>`;
const tag = '<script type="module" src="./desk.mjs"></script>';
if (!html.includes(tag)) throw Error("No module entry");
writeFileSync(process.argv[2] || "Genesis-Scenes.html", html.replace(tag, () => loader), { flag: "wx" });
