"""Private, local JVNV evaluation. See README for attribution and terms."""

import hashlib
import io
import json
import pathlib
import wave
import zipfile

import rangeread

root = pathlib.Path.cwd()


def write(name, data):
    (root / name).write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def prepare(src):
    labels = (
        rangeread.get_member(src, "jvnv_v1/transcription.csv")
        .decode("utf-8-sig")
        .splitlines()
    )
    rows = [line.split("|") for line in labels]
    nv_infos = [
        i
        for i in src.infolist()
        if "/nv_label/" in i.filename and i.filename.endswith(".txt")
    ]
    try:
        src.read(nv_infos[0])
    except zipfile.BadZipFile:
        rangeread.fetch(
            min(i.header_offset for i in nv_infos),
            max(i.header_offset + i.compress_size + 1024 for i in nv_infos),
        )
    refs = {}
    prompts = dict(anger="02", disgust="02", fear="02", happy="04", sad="02", surprise="02")
    for spk in ["F1", "F2", "M1", "M2"]:
        for kind in prompts:
            for key, nv, full_text in sorted(
                r for r in rows if r[0] == kind + "_regular_" + prompts[kind]
            ):
                if not (full_text.startswith(nv) and full_text.count(nv) == 1):
                    continue
                stem = f"{spk}_{key}"
                wav = f"jvnv_v1/{spk}/{kind}/regular/{stem}.wav"
                nvpath = f"jvnv_v1/nv_label/{spk}/{stem}.txt"
                if wav not in src.namelist() or nvpath not in src.namelist():
                    continue
                fields = rangeread.get_member(src, nvpath).decode().strip().split()
                if len(fields) != 3 or fields[-1] != "NV":
                    continue
                start, end = map(float, fields[:2])
                refs[f"{len(refs):03}.wav"] = {
                    "speaker": spk,
                    "source": wav,
                    "original": full_text,
                    "text": full_text[len(nv) :].lstrip("、。！？,.!? "),
                    "nv": nv,
                    "nv_interval_s": [start, end],
                    "remaining_annotated_nv": False,
                }
                break
    if len(refs) != 24:
        raise ValueError("Expected twenty-four JVNV recordings")
    # Fix the prompts before any acoustic comparison. One shared script per emotion.
    selected = [pathlib.Path(item["source"]).stem[3:] for item in refs.values()]
    expected = [k + "_regular_" + prompts[k] for k in prompts] * 4
    if selected != expected or len({x["text"] for x in refs.values()}) != 6:
        raise ValueError("changed prompts or speaker mapping")
    folder = root / "wavs"
    folder.mkdir(exist_ok=True)
    # Fetch the fixed set, checking each member by CRC when reading below.
    from concurrent.futures import ThreadPoolExecutor
    def preload(wav):
        with rangeread.init() as private_reader:
            rangeread.get_member(private_reader, wav)
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(preload, [ref["source"] for ref in refs.values()]))
    for name, ref in refs.items():
        data = rangeread.get_member(src, ref["source"])
        with wave.open(io.BytesIO(data), "rb") as w:
            assert (w.getnchannels(), w.getframerate(), w.getsampwidth()) == (
                1,
                48000,
                3,
            )
            cut = round(ref["nv_interval_s"][1] * w.getframerate())
            w.setpos(cut)
            pcm = w.readframes(w.getnframes())
            out = bytearray(len(pcm) // 3 * 2)
            out[::2], out[1::2] = pcm[1::3], pcm[2::3]
        with wave.open(str(folder / name), "wb") as w:
            w.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
            w.writeframes(out)
        with wave.open(str(folder / name), "rb") as w:
            assert (w.getnchannels(), w.getframerate(), w.getsampwidth()) == (
                1,
                48000,
                2,
            )
            ref.update(
                cut_frame=cut,
                seconds=w.getnframes() / 48000,
                source_sha256=hashlib.sha256(data).hexdigest(),
                output_sha256=hashlib.sha256((folder / name).read_bytes()).hexdigest(),
            )
            print(name, round(ref["seconds"], 2))
    write("references.json", refs)


if __name__ == "__main__":
    with rangeread.init() as src:
        prepare(src)
