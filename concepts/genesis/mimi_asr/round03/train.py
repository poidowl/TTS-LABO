"""Fit only the 8-way mixture recognizer. Fresh private current directory required."""
from pathlib import Path
import json
from features import cache, load_manifest
from core import raw, ann, align, simple, base_emissions, read
from heavy import train_view, np
from mixtures import fitmix, bytes_in

def main():
    if not __debug__:
        raise RuntimeError('Run without -O')
    if Path('feat').exists() or Path('mix-motion.npz').exists():
        raise FileExistsError('Use an empty working directory with only s480 and cvtrain')
    rows=list(load_manifest('s480'))
    files=sorted(Path('cvtrain/wavs').glob('*.wav'))
    refs=read('cvtrain/phones.json')
    assert sorted(refs)==[p.name for p in files] and len(files)==600 and len(rows)==480
    cache([r['resolved_wav_path'] for r in rows],'feat/s480')
    cache(files,'feat/cvtrain')
    F=raw('s480')
    S=ann(F)
    model=simple(F,S)
    for p,f in zip(files,raw('cvtrain'),strict=True):
        F.append(f)
        S.append(align(model,base_emissions(f,model),refs[p.name],f['level']))
    pack,x,y=train_view(F,S,'motion')
    result=fitmix(pack,x,y,8)
    np.savez('mix-motion.npz',**result)
    print('recordings, components, bytes',len(F),len(result['mu']),bytes_in(result))
if __name__=='__main__':main()
