"""Separate the two uses of PCM in TinyASR on paired JSUT inserts.

Build a throwaway local copy of the pinned upstream Rust runner. Feed PCM B
only into the speech flag decisions. The decoder always receives PCM A.
No upstream files are changed and no Rust library or audio is distributed.
"""

import argparse
import json
import os
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

import floor18
import numpy as np
import trial18 as t


def build(tiny, folder):
    for name in ("Cargo.toml", "Cargo.lock", "LICENSE"):
        shutil.copy(tiny / name, folder / name)
    shutil.copytree(tiny / "src", folder / "src")
    runner = folder / "src/bin/eval.rs"
    src = folder / "src/file.rs"

    def edit(p, before, after):
        text = p.read_text()
        t.require(text.count(before) == 1, "pinned source expected")
        p.write_text(text.replace(before, after))

    edit(src, "    vad_done: usize,", "    vad_input: Vec<f32>,\n    vad_done: usize,")
    edit(src, "vad_done: 0,", "vad_input: Vec::new(), vad_done: 0,")
    edit(
        src,
        "    pub fn push(&mut self, pcm: &[f32]) {",
        """    pub fn push(&mut self, pcm: &[f32]) {
        self.vad_input.extend_from_slice(pcm);""",
    )
    edit(
        src,
        "    pub fn finish(&mut self) {",
        """    pub fn override_vad_input(&mut self, x: &[f32]) {
        assert_eq!(self.audio.len(), x.len());
        self.vad_input.copy_from_slice(x);
    }
    pub fn finish(&mut self) {""",
    )
    edit(
        src,
        "self.audio.get(off..off + CHUNK)",
        "self.vad_input.get(base_samp + off..base_samp + off + CHUNK)",
    )
    edit(
        runner,
        "            tr.push(&pcm);",
        """            assert_eq!(pcm.len(), 160000);
            tr.push(&pcm[..80000]);
            tr.override_vad_input(&pcm[80000..]);""",
    )
    subprocess.run(
        ["cargo", "build", "--release", "--offline", "--locked", "--bin", "eval"],
        cwd=folder,
        check=True,
    )
    return folder / "target/release/eval"


def run(p):
    groups = ("quiet", "outside")
    base = {
        g: [
            json.loads(s)[3]["ja-Kana"]
            for s in (p.out / (g + ".jsonl")).read_text().splitlines()
        ]
        for g in groups
    }
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        exe = build(p.tiny, Path(tmp))
        with subprocess.Popen(
            [str(exe), "ja-Kana"],
            cwd=p.tiny,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        ) as proc:
            for i, (wav, _) in enumerate(t.trial15.files(p.j4, t.NEW)):
                voice, ref = t.scenes17.extract(wav)
                pcm = floor18.parts(voice, i)
                for audio in groups:
                    for vad in groups:
                        signal = np.r_[pcm[audio], pcm[vad]].astype("<f4") / 32768
                        proc.stdin.write(
                            struct.pack("<I", len(signal)) + signal.tobytes()
                        )
                        proc.stdin.flush()
                        line = proc.stdout.readline()
                        t.require(line.endswith(b"\n") and b"\t" not in line, "output")
                        text = line[:-1].decode("utf8")
                        t.require(
                            audio != vad or text == base[audio][i],
                            "unaltered runner mismatch",
                        )
                        rows.append(
                            {
                                **t.count(audio, i, vad, ref, t.reading(text)),
                                "same_text_as_native": int(text == base[audio][i]),
                            }
                        )
            proc.stdin.write(bytes(4))
            proc.stdin.close()
            t.require(not proc.stdout.read() and proc.wait() == 0, "runner crash")
    t.write_csv(p.out / "vad.csv", rows)


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("config", type=Path)
    args = cli.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private output")
    t.require(t.protocol(p) == t.load(t.HERE / "freeze.json"), "different conditions")
    run(p)
