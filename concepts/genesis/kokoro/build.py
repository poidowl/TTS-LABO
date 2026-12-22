"""Bundle a private, self-contained local audition desk from two matched input files."""

import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "algebra"))
from audit import digest
from io_local import HERE, fresh, read
from page import inline_source


def bundle():
    source = inline_source()
    end = (HERE / "desk-ui.js").read_text(encoding="utf8")
    if not end or not source.endswith(end):
        raise ValueError("Check Genesis browser entry point")
    parts = [source.removesuffix(end)]
    bindings = {"../algebra/desk-engine.mjs": "engine"}

    def inject(m):
        return "const {" + m[1] + "} = " + bindings[m[2]] + ";"

    for stem in ("mind", "voice", "observe", "stories", "timeline"):
        body = (ROOT / (stem + ".mjs")).read_text(encoding="utf8")
        body = re.sub(r"""import sparkless from ["']\.\./on_air/sparkless\.cjs["'];""", "", body)
        body = re.sub(r"""import\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];""", inject, body)
        names = re.findall(r"^export (?:function|const) (\w+)", body, flags=re.M)
        body = re.sub(r"^export ", "", body, flags=re.M)
        parts.append(
            "const " + stem + "=(()=>{\n" + body + "\nreturn {" + ",".join(names) + "};})();"
        )
        bindings["./" + stem + ".mjs"] = stem
    parts.append((ROOT / "desk.js").read_text(encoding="utf8"))
    code = "\n".join(parts)
    if "</script" in code.lower():
        raise ValueError("Script tags in local source")
    return code


def build(rules, scales, out):
    units = read(scales)
    if units["model"] != digest(rules):
        raise ValueError("Measurement belongs to another model")
    data = dict(
        model=read(rules),
        units=units["unit"],
        modelHash=units["model"],
        unitsHash=digest(scales),
        example=read(ROOT / "example.json"),
        readings=(ROOT / "readings.txt").read_text(encoding="utf8").splitlines(),
    )
    code = bundle()
    raw = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    html = (ROOT / "desk.html").read_text(encoding="utf8")
    for token in ("/*SOURCE*/", "/*DATA*/", "<!--LICENSE-->"):
        if html.count(token) != 1:
            raise ValueError("Missing placeholder")
    notice = (ROOT.parents[2] / "LICENSE").read_text(encoding="utf8")
    html = html.replace("<!--LICENSE-->", "<!-- Code\n" + notice + "\n-->")
    html = html.replace("/*SOURCE*/", code).replace("/*DATA*/", raw.replace("<", r"\u003c"))
    with (fresh(out) / "index.html").open("x", encoding="utf8") as f:
        f.write(html)


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("rules", "scales", "out"):
        p.add_argument(key, type=Path)
    build(**vars(p.parse_args()))
