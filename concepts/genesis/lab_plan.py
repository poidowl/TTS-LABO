"""One local chat request per round for six isolated branches."""
import http.client
import json
from urllib.parse import urlsplit

from lab_rules import OPTIONS, ROLES, program


def request(endpoint, model, history):
    prompt = """ぬくみの音声合成を6班で改善。各班の直近結果を見て別の式を作る。
JSONのみ。各班の値は {"expr":"式","why":"検証する仮説"}。キーは A,B,C,D,E,F。
式は指定変数と数値、四則演算、abs、括弧のみ。出力は範囲に制限される。
A,Bは小さいほど選ばれる。left,rightは不一致、durationはフレーム差、pitchは音高差。
Bのcutは素材の不連続、jumpは振幅の段差。Cのpitchは原音高、positionは0〜1。
DはlevelがdB。Eのdriftは前フレームからの予測位相差をπで割った値。
Fはクリック、二階差分、音量段差を使い、劣化音の損失を大きくする。
各班の親の式と直近値を参考にする。変数と範囲 """ + json.dumps(ROLES, ensure_ascii=False)
    return chat(endpoint, model, prompt, history)


def chat(endpoint, model, prompt, history):
    url = urlsplit(endpoint)
    if (url.scheme != "http" or url.hostname not in {"127.0.0.1", "localhost", "::1"}
            or url.username or url.password or url.fragment or url.query):
        raise ValueError("local HTTP endpoint required")
    conn = http.client.HTTPConnection(url.hostname, url.port or 80, timeout=90)
    payload = dict(model=model, stream=False, temperature=0.5, max_tokens=1400,
                   messages=[dict(role="system", content=prompt),
                             dict(role="user", content=json.dumps(history, ensure_ascii=False))])
    try:
        conn.request("POST", url.path, json.dumps(payload), {"Content-Type": "application/json"})
        res = conn.getresponse()
        if res.status != 200:
            raise ValueError(f"LLM HTTP {res.status}")
        answer = json.loads(res.read(256000))["choices"][0]["message"]["content"]
        return json.loads(answer.split("</think>")[-1].strip().removeprefix("```json").removesuffix("```"))
    finally:
        conn.close()


def plan(args, history, index, seen):
    suggestions = {}
    error = ""
    if args.model:
        try:
            suggestions = request(args.endpoint, args.model, history)
        except Exception as exc:
            error = str(exc)[:160]
    plans = {}
    for role, options in OPTIONS.items():
        try:
            proposal = suggestions[role]
            expr = proposal["expr"].strip()
            program(role, expr)
            if expr in seen[role]:
                raise ValueError("repeat")
            plans[role] = dict(expr=expr, why=str(proposal["why"])[:200], source="LLM")
        except (KeyError, TypeError, AttributeError, ValueError, SyntaxError, IndexError):
            choices = [s for s in options if s not in seen[role]]
            if choices:
                expr = choices[0]
            else:
                expr = f"({options[index % len(options)]})*{0.75 + (index*0.618034)%0.5:.5f}"
            plans[role] = dict(expr=expr, why="単独比較 " + ROLES[role][0], source="local sweep")
        seen[role].add(plans[role]["expr"])
    return plans, error
