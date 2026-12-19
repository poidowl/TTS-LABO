"""Only return counts, never names or identifiers."""
import json
from urllib.request import ProxyHandler, build_opener

def counts(rows):
    groups = {s["speaker_uuid"]: {t["id"] for t in s["styles"]
              if t.get("type", "talk") == "talk"} for s in rows}
    return dict(speakers=sum(bool(v) for v in groups.values()),
                styles=len(set().union(*groups.values())),
                multiple=sum(len(v)>1 for v in groups.values()))

if __name__ == "__main__":
    with build_opener(ProxyHandler({})).open("http://127.0.0.1:50021/speakers", timeout=5) as f:
        print(json.dumps(counts(json.load(f))))
