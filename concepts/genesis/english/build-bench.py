"""Bundle the offline speech bench using a pinned CMUdict checkout and esbuild."""
import argparse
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
args = parser.parse_args()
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
licenses = [here.parents[2] / "LICENSE", args.cmudict / "LICENSE"]
notice = "\n".join(p.read_text(encoding="utf-8") for p in licenses)
code = subprocess.check_output(["esbuild", entry, "--platform=browser", "--format=iife",
                                "--minify", "--bundle"], cwd=here).decode()
page = (here / template).read_text(encoding="utf-8")
page = page.replace("@@LICENSE@@", html.escape(notice))
page = page.replace("@@DICT@@", base64.b64encode(gzip.compress(packed, mtime=0)).decode())
page = page.replace("@@BUNDLE@@", code.replace("</script", r"<\/script"))
with args.output.open("x", encoding="utf-8") as f:
    f.write(page)
