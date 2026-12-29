"""Cache only requested byte ranges of the public JVNV v1 ZIP."""

import subprocess
import zipfile
import zlib
from contextlib import contextmanager
from pathlib import Path

URL = "https://ss-takashi.sakura.ne.jp/corpus/jvnv/jvnv_ver1.zip"
SIZE = 1778635432
CACHE = Path("jvnv-v1.partial.zip")


def fetch(start, stop):
    stop = min(stop, SIZE)
    data = subprocess.check_output(
        [
            "curl",
            "--retry",
            "2",
            "--max-time",
            "40",
            "--max-filesize",
            str(stop - start),
            "-sfSL",
            "-r",
            f"{start}-{stop - 1}",
            URL,
        ]
    )
    if len(data) != stop - start:
        raise ValueError("JVNV archive range unavailable or changed")
    with CACHE.open("r+b") as file:
        file.seek(start)
        file.write(data)


@contextmanager
def init():
    if not CACHE.exists():
        with CACHE.open("xb") as file:
            file.truncate(SIZE)
    if CACHE.stat().st_size != SIZE:
        raise ValueError("Unexpected cache size")
    if not zipfile.is_zipfile(CACHE):
        fetch(SIZE - 1024 * 1024, SIZE)
    # On-demand downloads populate the cache through a separate handle. Avoid stale reads.
    with CACHE.open("rb", buffering=0) as stream, zipfile.ZipFile(stream) as archive:
        yield archive


def get_member(archive, name):
    try:
        return archive.read(name)
    except (zipfile.BadZipFile, zlib.error):
        i = archive.getinfo(name)
        fetch(i.header_offset, i.header_offset + i.compress_size + 1024)
        return archive.read(name)
