"""Private CV22 Japanese panels for MIMI. No downloads or recognition scores.

Run python3 prepare.py /path/to/R3/replay /path/to/output [CV22 source dir]
with pyopenjtalk-plus 0.4.1.post11, its dictionary, PyAV 16.0.1 and Python 3.12.
Keep all generated files local. Only the script and aggregate statistics are for sharing.
"""

from collections import defaultdict
from hashlib import sha256
from pathlib import Path
import csv
import io
import json
import os
import re
import sys
import tarfile
import unicodedata
import wave

import av
import pyopenjtalk

if not __debug__:
    raise RuntimeError("Run with assertions enabled")

PHONE_SET = set(
    "a i u e o N k g s sh z j t ch ts d n h f b p m y r w v cl ky gy ny hy by py my ry kw gw dy ty fy".split()
)
STAGES = (("cv4", 72), ("cvdev", 24))
PRIOR = dict(
    dev=12,
    fresh=24,
    confirm=18,
    j2=24,
    j3=24,
    multi=8,
    v2=16,
    v3=24,
    cvtrain=600,
    cv3=24,
)
SALT = "mimi-asr-04|"
EXPECTED = {
    "cv_test.tar": "40cd0b6d2a9d35cf9c866f93cac15db6facdff04fac7131f940a936640958f4c",
    "cvtest.tsv": "11b2ee424381fe08d9a9eabaca1e138866b009f06da4846dafac1bc79f26ce8f",
    "cvtrain.tsv": "977235eadb45e0b45b0ed5c3687c60b85b3a572f89f5cad12ce84dcbf183bd1d",
}


def digest(data):
    return sha256(data).hexdigest()


def rank(string):
    return digest((SALT + string).encode())


def read_tsv(path):
    with path.open(encoding="utf-8") as file:
        yield from csv.DictReader(file, delimiter="\t", quoting=csv.QUOTE_NONE)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def normalized(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFKC", text).casefold()
        if not c.isspace() and not unicodedata.category(c).startswith("P")
    )


def fold(phones):
    return tuple(
        p.lower() if p in ("I", "U") else p
        for p in phones
        if p not in ("_", "sil", "pau")
    )


def phones_for(text):
    return fold(
        pyopenjtalk.g2p(
            text,
            join=False,
            use_vanilla=True,
            run_marine=False,
            use_tsqyomi=False,
            use_sudachi_kanji_yomi=False,
            predict_nani=False,
        )
    )


def pcm_digest(path):
    with wave.open(str(path), "rb") as wav:
        return digest(wav.readframes(wav.getnframes()))


def decode(mp3):
    chunks = []
    with av.open(io.BytesIO(mp3)) as src:
        stream = src.streams.audio[0]
        stream.thread_count = 1
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for frame in src.decode(stream):
            chunks.extend(p.to_ndarray().tobytes() for p in resampler.resample(frame))
        chunks.extend(p.to_ndarray().tobytes() for p in resampler.resample(None))
    audio = b"".join(chunks)
    assert 0.1 < len(audio) / 32000 < 30
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        wav.writeframes(audio)
    return out.getvalue(), digest(audio), len(audio) / 32000


def save(path, data):
    if path.exists():
        assert path.read_bytes() == data, "Inconsistent existing output"
    else:
        with path.open("xb") as file:
            file.write(data)


def save_json(path, obj):
    save(path, (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode())


def previous(base):
    texts, phones, pcm, mp3 = set(), set(), set(), set()
    transcript = (base / "j3/transcript_utf8.txt").read_text(encoding="utf-8")
    texts.update(
        normalized(line.split(":", 1)[1]) for line in transcript.splitlines() if line
    )
    rows = (base / "s480").read_text().splitlines()
    assert len(rows) == 480
    for line in rows:
        item = json.loads(line)
        phones.add(fold(x["symbol"] for x in item["phones"]))
        pcm.add(pcm_digest(item["wav_path"]))
    for panel, count in PRIOR.items():
        root = base / panel
        seqs = read_json(root / "phones.json")
        assert len(seqs) == count
        for name, seq in seqs.items():
            phones.add(fold(seq))
            pcm.add(pcm_digest(root / "wavs" / name))
        if panel in ("multi", "v2", "v3", "cv3", "cvtrain"):
            refs = read_json(root / "references.json")
            assert refs.keys() == seqs.keys()
            for ref in refs.values():
                texts.add(normalized(ref["text"]))
                if "original" in ref:
                    texts.add(normalized(ref["original"]))
                if panel in ("cv3", "cvtrain"):
                    mp3.add(ref["source_sha256"])
    assert len(pcm) == 480 + sum(PRIOR.values())
    return texts, phones, pcm, mp3


def main(base, output, source):
    os.umask(0o077)
    for name, expected in EXPECTED.items():
        h = sha256()
        with (source / name).open("rb") as f:
            for block in iter(lambda: f.read(1024**2), b""):
                h.update(block)
        assert h.hexdigest() == expected, name
    texts, phones, pcm, mp3 = previous(base)
    train = {row["client_id"] for row in read_tsv(source / "cvtrain.tsv")}
    rows = {row["path"]: row for row in read_tsv(source / "cvtest.tsv")}
    old = {
        ref["source_sha256"] for ref in read_json(base / "cv3/references.json").values()
    }
    summary = dict(
        inputs=EXPECTED,
        python=sys.version.split()[0],
        av=av.__version__,
        pyopenjtalk=pyopenjtalk.__version__,
        order_prefix=SALT,
        prior_counts={"s480": 480, **PRIOR},
        panels={},
    )
    with tarfile.open(source / "cv_test.tar", "r:") as archive:
        files = {
            Path(m.name).name: m
            for m in archive
            if m.isfile() and m.name.endswith(".mp3")
        }
        assert files.keys() == rows.keys()
        seen_old = set()
        clients = set()
        by_client = defaultdict(list)
        for name, info in files.items():
            row = rows[name]
            client = row["client_id"]
            assert client not in train
            source_hash = digest(archive.extractfile(info).read())
            if source_hash in old:
                seen_old.add(source_hash)
                clients.add(client)
            if (
                source_hash not in mp3
                and int(row["up_votes"]) >= 2
                and int(row["down_votes"]) == 0
                and re.fullmatch(
                    "[ぁ-んァ-ヶー一-龥、。？！々・]{7,40}", row["sentence"]
                )
            ):
                by_client[client].append(row)
        assert seen_old == old and len(clients) == 12
        candidates = iter(sorted(by_client, key=rank))
        for panel, count in STAGES:
            root = output / panel
            (root / "wavs").mkdir(parents=True, exist_ok=True)
            labels, refs = {}, {}
            for client in candidates:
                if client in clients:
                    continue
                for row in sorted(by_client[client], key=lambda r: rank(r["path"])):
                    text = row["sentence"]
                    key = normalized(text)
                    if not key or key in texts:
                        continue
                    seq = phones_for(text)
                    if not seq or set(seq) - PHONE_SET or seq in phones:
                        continue
                    src = archive.extractfile(files[row["path"]]).read()
                    wav, audio_hash, seconds = decode(src)
                    if audio_hash in pcm or digest(src) in mp3:
                        continue
                    texts.add(key)
                    phones.add(seq)
                    mp3.add(digest(src))
                    pcm.add(audio_hash)
                    clients.add(client)
                    i = len(refs)
                    name = f"{i:03}.wav"
                    save(root / "wavs" / name, wav)
                    labels[name] = seq
                    refs[name] = dict(
                        text=text,
                        speaker=f"{panel}-{i:03}",
                        seconds=seconds,
                        source_sha256=digest(src),
                        sha256=digest(wav),
                    )
                    break
                if len(refs) == count:
                    break
            assert len(refs) == count == len(list((root / "wavs").glob("*.wav")))
            save_json(root / "phones.json", labels)
            save_json(root / "references.json", refs)
            stats = dict(
                clips=count,
                distinct_clients=count,
                phones=sum(map(len, labels.values())),
                seconds=round(sum(r["seconds"] for r in refs.values()), 6),
                phones_sha256=digest((root / "phones.json").read_bytes()),
                references_sha256=digest((root / "references.json").read_bytes()),
            )
            summary["panels"][panel] = stats
            print(panel, stats, flush=True)
        assert len(clients) == 12 + sum(n for _, n in STAGES) and not clients & train
    save_json(output / "summary.json", summary)


if __name__ == "__main__":
    base = Path(sys.argv[1]).resolve()
    source = (
        Path(sys.argv[3]).resolve()
        if len(sys.argv) > 3
        else (base / "cv3").resolve().parent
    )
    main(base, Path(sys.argv[2]).resolve(), source)
