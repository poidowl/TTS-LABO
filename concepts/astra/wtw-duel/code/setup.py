"""Extract only the pinned source files from two local git checkouts."""
from pathlib import Path
import hashlib,json,subprocess,sys
root=Path(__file__).resolve().parents[1]
pins=json.loads((root/'code/pins.json').read_text())
if len(sys.argv)!=3:
    sys.exit('usage: python3 code/setup.py /path/to/TTS-LABO /path/to/World')
for target,(name,digest) in pins['sources'].items():
    repo,sha=pins['refs'][target.split('/')[0]]
    git=sys.argv[2 if repo=='mmorise/World' else 1]
    raw=subprocess.check_output(['git','-C',git,'show',f'{sha}:{name}'])
    content=(raw.decode().rstrip()+'\n').encode()
    if hashlib.sha256(content).hexdigest()!=digest:
        sys.exit('Pinned source hash mismatch: '+name)
    dest=root/target
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_bytes(content)
print('Verified',len(pins['sources']),'pinned inputs')
