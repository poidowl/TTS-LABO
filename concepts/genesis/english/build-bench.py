"""Bundle the offline speech bench using a pinned CMUdict checkout and esbuild."""
import argparse
import json
import base64
from hashlib import sha256
from pathlib import Path
import gzip
import html
import subprocess

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("cmudict", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--dialogue", action="store_true", help="Build the conversation player")
parser.add_argument("--spelling", type=Path, help="Optional locally fitted spelling table for the conversation player")
parser.add_argument("--contrast", type=Path, help="Optional aggregate English phone contrasts")
parser.add_argument("--contour", type=Path, help="Optional time-varying English contrasts, for comparison")
parser.add_argument("--clock", type=Path, help="Optional English phrase timing table")
parser.add_argument("--notice", action="append", type=Path, default=[], help="Retain an additional source notice")
args = parser.parse_args()
if (args.spelling or args.contrast or args.clock) and not args.dialogue:
    parser.error("Use --dialogue with additional tables")
if args.contour and not args.contrast:
    parser.error("--contour needs --contrast as its reference")
if (args.contrast or args.clock) and not args.notice:
    parser.error("Include --notice with the source and license for the learned voice rules")
if args.contrast and json.loads(args.contrast.read_bytes()).get("version") == "en-coarticulation-1":
    parser.error("Pass coarticulation via --contour alongside the original --contrast")
if args.contour:
    motion = json.loads(args.contour.read_bytes())
    if (motion.get("version") == "en-coarticulation-1" and args.clock
            and "release" in json.loads(args.clock.read_bytes())):
        parser.error("Use a duration-only clock with coarticulation")
entry = "dialogue-player.mjs" if args.dialogue else "bench.mjs"
template = "dialogue.html" if args.dialogue else "bench.html"
data = (args.cmudict / "cmudict.dict").read_bytes()
if sha256(data).hexdigest() != "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22":
    parser.error("Use cmusphinx/cmudict revision 74790861f652b15e4ac49015a90074ad62a27690.")
# Use the same spelling, punctuation and variant selection as the CLI.
packed = subprocess.check_output(["node", "--input-type=module", "-e", """
import { readFileSync } from "node:fs";
import { parseCMU } from "./words.mjs";
import { deepStrictEqual } from "node:assert";
import { packCMU, parsePackedCMU } from "./slim-dict.mjs";
const entries = parseCMU(readFileSync(0, "utf8"));
const text = packCMU(entries);
deepStrictEqual([...parsePackedCMU(text)], [...entries]);
process.stdout.write(text);
"""], input=data, cwd=here)
licenses = [here.parents[2] / "LICENSE", args.cmudict / "LICENSE", *args.notice]
notice = "\n".join(p.read_text(encoding="utf-8") for p in licenses)
code = subprocess.check_output(["esbuild", entry, "--platform=browser", "--format=iife",
                                "--minify", "--bundle"], cwd=here).decode()
page = (here / template).read_text(encoding="utf-8")
for key, path in [("SPELLING", args.spelling), ("CONTRAST", args.contrast), ("CONTOUR", args.contour), ("CLOCK", args.clock)]:
    encoded = ""
    if path:
        raw = path.read_bytes()
        if key == "CONTRAST" and args.contour and json.loads(raw).get("contour"):
            parser.error("--contrast must hold the static reference when comparing two tables")
        subprocess.run(["node", "--input-type=module", "-e", """
import { readFileSync } from "node:fs";
import { parseSpelling } from "./words.mjs";
import { validateContrast } from "./contrast.mjs";
import { validateClock } from "./clock.mjs";
const fn = {SPELLING:parseSpelling, CONTRAST:validateContrast, CONTOUR:validateContrast, CLOCK:validateClock}[process.argv[1]];
const table = JSON.parse(readFileSync(0, "utf8"));
fn(table);
if (process.argv[1] === "CONTOUR" && !table.contour)
  throw Error("--contour requires a table fitted with time-varying contrasts");
""", key], cwd=here, input=raw, check=True)
        encoded = base64.b64encode(gzip.compress(raw, mtime=0)).decode()
    page = page.replace("@@"+key+"@@", encoded)
page = page.replace("@@DICT@@", base64.b64encode(gzip.compress(packed, mtime=0)).decode())
page = page.replace("@@BUNDLE@@", code.replace("</script", r"<\/script"))
page = page.replace("@@LICENSE@@", html.escape(notice))
with args.output.open("x", encoding="utf-8") as f:
    f.write(page)
