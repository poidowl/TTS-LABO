"""Neural control only. Mikasa0231 ONNX export, Japanese HuBERT phoneme CTC v4."""
from pathlib import Path
import json, argparse, hashlib, itertools
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly
import onnxruntime as ort

FILES = {
    "phoneme_ctc.onnx": "bd1e2e2459528f1c33be0e8fef98754334dbbad9c4403322667e2feca3b8c177",
    "vocab.json": "79aee312b56ec71c4b6a040be0ea5b80750b042445238336674fe931b15e420e",
}

def recognize(model, wavs):
    for name, digest in FILES.items():
        if hashlib.file_digest((model / name).open('rb'),'sha256').hexdigest() != digest:
            raise ValueError('unexpected model assets')
    ort.disable_telemetry_events()
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    net = ort.InferenceSession(str(model / 'phoneme_ctc.onnx'), opts, providers=['CPUExecutionProvider'])
    labels = {i: p for p, i in json.loads((model / 'vocab.json').read_text()).items()}
    ignored = set('pau sil PAD SOS EOS UNK'.split())
    out = {}
    for f in sorted(wavs.glob('*.wav')):
        rate, x = wavfile.read(f)
        if x.dtype != np.int16 or x.ndim != 1 or not 0.1 <= len(x)/rate <= 30:
            raise ValueError('expected 0.1-30s mono PCM16')
        y = resample_poly(x.astype('f8')/32768, 16000, rate)
        y = (y-y.mean()) / np.sqrt(y.var()+1e-7)
        z, = net.run(None, {'input_values': y[None].astype('f')})
        seq = [labels[i] for i, _ in itertools.groupby(z[0].argmax(axis=1))]
        out[f.name] = [p for p in seq if p not in ignored]
    if not out:
        raise ValueError('empty directory')
    return out

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for key in ('model','wavs','output'):
        p.add_argument(key,type=Path)
    a = p.parse_args()
    a.output.write_text(json.dumps(recognize(a.model,a.wavs),indent=2))
