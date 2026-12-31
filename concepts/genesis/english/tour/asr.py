"""Secondary probe only. Frozen English transcription, no prompt or reference text."""
import argparse
import json
import re
from pathlib import Path

from faster_whisper import WhisperModel
from arctic import texts


def tokenize(s):
    return re.findall("[a-z]+(?:'[a-z]+)*", s.lower().replace("’", "'"))


def edits(a, b):
    row = list(range(len(b)+1))
    for i, x in enumerate(a, 1):
        new = [i]
        for j, y in enumerate(b, 1):
            new.append(min(new[-1]+1, row[j]+1, row[j-1]+(x != y)))
        row = new
    return row[-1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('phase', choices=['dev', 'test'])
    parser.add_argument('directory', type=Path)
    parser.add_argument('model', type=Path)
    args = parser.parse_args()
    path = args.directory / args.phase
    ids = range(1, 21) if args.phase == "test" else range(97, 101)
    names = [f"arctic_{'b' if args.phase == 'test' else 'a'}{i:04}" for i in ids]
    model = WhisperModel(str(args.model), device='cpu', compute_type='int8',
                         cpu_threads=1, local_files_only=True)
    variants = ["slt", "plain", "uniform", "rhythm", "movement", "both", "relative", "transfer"]
    if args.phase == 'test':
        variants.extend(["oldGuess", "newGuess"])
    predicted = {}
    for name in names:
        predicted[name] = {}
        for key in variants:
            wav = (args.directory / "slt/wav" / (name + ".wav") if key == 'slt'
                   else path / (name + '-' + key + '.wav'))
            segments, _ = model.transcribe(str(wav), language="en", temperature=0.0,
                                           condition_on_previous_text=False,
                                           beam_size=3, vad_filter=False)
            predicted[name][key] = ''.join(seg.text for seg in segments)
        print(name, flush=True)
    with (path / 'predicted.json').open('x') as dst:
        json.dump(predicted, dst)
    prompts = texts(args.directory / "slt")
    total = sum(len(tokenize(prompts[name])) for name in names)
    print("Reference words", total)
    for key in predicted[names[0]]:
        errors = [edits(tokenize(prompts[name]), tokenize(predicted[name][key])) for name in names]
        print(key, sum(errors), round(100 * sum(errors)/total, 2), errors)


if __name__ == '__main__':
    main()
