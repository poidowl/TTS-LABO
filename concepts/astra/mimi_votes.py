"""Observed conditional response rates on this panel, one listener at a time."""
import json
import sys
from pathlib import Path


def summarize(data, key):
    rows = data['rows']
    if (data['version'] != 'MIMI-0.1' or len(rows) != len(key)
            or any(not r['heard'] or any(r[k] != v for k, v in t.items())
                   for r, t in zip(rows, key))):
        raise ValueError("Panel mismatch or incomplete session")
    result = {}
    for rule in ('SOLO', 'REF'):
        for flag in (False, True):
            group = [r for r in rows if bool(r['hits'][rule]) == flag]
            counts = {}
            for field in ('clear', 'odd'):
                answers = [r[field] for r in group]
                if set(answers) - {'yes', 'no', 'unsure'}:
                    raise ValueError("Unknown response")
                yes, no = answers.count('yes'), answers.count('no')
                counts[field] = dict(yes=yes, no=no, unsure=answers.count('unsure'),
                    observed_rate=yes/(yes+no) if yes+no else None)
            result[rule + ('_REVIEW' if flag else '_PASS')] = counts
    return result


if __name__ == '__main__':
    print(json.dumps(summarize(*[json.loads(Path(p).read_text()) for p in sys.argv[1:]]),
                     indent=2))
