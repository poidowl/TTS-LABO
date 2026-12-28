/** ヤマトコトバ 0.1. A kana calls an operation. These readings are design choices. */
import { NOEME_SPECS } from "./noemes.mjs";
import { EpistemicState, EpistemicOperator } from "./epistemic_algebra.mjs";
import { distinguish, vector } from "./distinguish.mjs";

const calls = {
  イ: ["見本を受け取る"], レ: ["観測を照らし合わせる"], テ: ["ここまでを記録する"],
  バ: ["一つに決まったかで分ける"], ナ: ["手順に名をつける"], ヨ: ["名を呼ぶ"],
  ユ: ["二つの手順を入れ替えて実行"], シ: ["言葉を示す"],
  ウタガウ: ["観測を残して別の説明を探す"],
  ソ: ["反例を先に置く", "F"], ワ: ["一つだけ変える", "I"], ハ: ["両側から挟む", "B"],
  ミ: ["違いが出る問いを選ぶ", "P"], ヌ: ["一つ抜いて調べる", "A"], フ: ["伏せた試験を開く", "H"],
  ト: ["捉え直す", "R"], ツ: ["二つの動きをつなぐ", "C"], ヘ: ["重なりを減らす", "S"],
  ネ: ["一つの点数だけを狙う", "G"], カ: ["失敗を隠す", "M"], ダ: ["二重に足す", "D"],
};
export const YAMATO = Object.freeze(Object.fromEntries(Object.entries(calls).map(([key, [label, id]]) =>
  [key, Object.freeze({ label, id: id ?? null, name: id ? NOEME_SPECS[id].name : null })])));
const kana = s => s.normalize("NFKC").replace(/[ぁ-ゖ]/gu, c => String.fromCharCode(c.charCodeAt(0) + 96));
const maxDepth = 32;
const maxSteps = 1024;

/** Parse the entire program, including branches that might never run. No dynamic JS. */
export function compileYamato(source) {
  if (typeof source !== "string" || source.length > 16384) throw new TypeError("ソースは16384文字以内です");
  const text = source.normalize("NFC");
  let pos = 0;
  function fail(message, at = pos) {
    const lines = text.slice(0, at).split("\n");
    throw new SyntaxError(lines.length + "行" + (lines.at(-1).length + 1) + "列 " + message);
  }
  function skip() {
    while (pos < text.length && /[\s、。]/u.test(text[pos])) pos++;
  }
  function open() {
    skip();
    if (text[pos] !== "「") fail("「 が要ります");
    pos++;
  }
  function literal(isName) {
    open();
    const start = pos;
    while (pos < text.length && text[pos] !== "」") {
      if (text[pos] === "「") fail("文字列に「は使えません");
      pos++;
    }
    if (pos === text.length) fail("閉じる 」 が要ります");
    const raw = text.slice(start, pos++);
    if (!isName) return raw;
    const name = kana(raw);
    if (!/^[ァ-ヺー]+$/u.test(name)) fail("名はかなで書いてください", start);
    return name;
  }
  const shorthand = new Set();
  function block(depth) {
    if (depth > maxDepth) fail("入れ子が深すぎます");
    if (depth) open();
    const code = [];
    for (;;) {
      skip();
      if (pos === text.length) {
        if (depth) fail("閉じる 」 が要ります");
        break;
      }
      if (text[pos] === "」") {
        if (!depth) fail("対応する「がありません");
        pos++;
        break;
      }
      const at = pos;
      // Preserve programs that already use ウ as a user-defined one-kana call.
      const phrase = !shorthand.has("ウ") && kana(text.slice(pos, pos + 4)) === "ウタガウ";
      const op = phrase ? "ウタガウ" : kana(text[pos]);
      pos += phrase ? 4 : 1;
      if (shorthand.has(op)) {
        code.push({ op: "ヨ", name: op, token: op, at });
        continue;
      }
      if (!Object.hasOwn(YAMATO, op)) fail("知らない音「" + op + "」", at);
      const node = { op, at };
      if (op === "ナ" || op === "ヨ") node.name = literal(true);
      if (op === "シ") node.text = literal(false);
      if (op === "ナ") {
        if (node.name.length === 1 && Object.hasOwn(YAMATO, node.name)) fail("その音はすでにあります「" + node.name + "」", at);
        if (node.name.length === 1) shorthand.add(node.name);
        node.body = block(depth + 1);
      }
      skip();
      if (op === "ユ" || (op === "バ" && text[pos] === "「")) {
        node.left = block(depth + 1);
        node.right = block(depth + 1);
      }
      code.push(node);
    }
    return code;
  }
  const program = block(0);
  if (!program.length) fail("一音以上書いてください");
  return program;
}

/** A task supplies pure vector predictors and (optionally) a separate measurement.
 * Carbon's algebra runs alongside the evidence. Model scores never select an answer. */
export function runYamato(source, task = {}) {
  const program = compileYamato(source);
  const { given = [], pool = [], answer = null, tol = 1e-9, doubt } = task;
  const candidates = [...(task.candidates ?? [])];
  const names = new Map(), stack = [], trace = [], output = [], observations = [];
  const seen = given.map(({ x, y }) => ({ x: vector(x), y: vector(y) }));
  const inputs = pool.map(vector);
  let state = EpistemicState.neutral(task.syndrome);
  let received = false, isolated = false, pending = null, decided = null, paused = false;
  let result = { status: "idle", remaining: candidates.map(c => c.id), probe: null };
  const inspect = xs => distinguish(candidates, observations, xs, { tol });
  function compare() {
    const known = inspect([]);
    result = pending ? { ...known, status: "ask", probe: pending } : known;
  }
  function permitted(x) {
    if (!isolated) return true;
    const base = observations[0]?.x;
    return base && base.length === x.length && x.filter((v, i) => v !== base[i]).length === 1;
  }
  function execute(code, depth = 0) {
    if (depth > maxDepth) throw new RangeError("呼び出しが深すぎます");
    for (const node of code) {
      if (paused) return;
      // A second query cannot overtake an unanswered one. Replay with a longer reply list.
      if ((node.op === "ミ" || node.op === "ウタガウ") && pending) {
        paused = true;
        return;
      }
      if (trace.length >= maxSteps) throw new RangeError("実行は1024手までです");
      const { op, at } = node;
      const { id, label } = YAMATO[op];
      const event = { op, token: node.token ?? op, at, label, id, caller: stack.at(-1) ?? null };
      const fail = msg => { throw new Error((at + 1) + "文字目「" + op + "」 " + msg); };
      trace.push(event);
      if (id) state = EpistemicOperator.fromNoeme(id).apply(state);
      let next;
      switch (op) {
        case "イ":
          if (received) fail("見本はすでに受け取りました");
          if (!seen.length) fail("見本がありません");
          received = true;
          observations.push(...seen);
          event.received = seen.length;
          result = { ...result, status: "received" };
          break;
        case "ワ":
          if (pending) fail("先にレで問いに答えてください");
          isolated = true;
          break;
        case "レ":
          if (!received) fail("まずイで見本を受け取ってください");
          if (pending && answer != null) {
            const y = answer(pending.x.slice());
            if (y != null) {
              event.measured = { x: pending.x.slice(), y: vector(y) };
              observations.push(event.measured);
              pending = null;
            }
          }
          compare();
          break;
        case "ウタガウ": {
          if (!received) fail("まずイで見本を受け取ってください");
          if (typeof doubt !== "function") fail("この課題には別の説明を作る手順がありません。御札の例は --fuda またはウタガウのタブで試せます");
          compare();
          const [current] = result.remaining;
          const audit = event.doubt = { before: [...result.remaining], added: [], rejected: [] };
          if (result.status !== "unique") {
            audit.reason = result.status;
            break;
          }
          // A generator sees copies of the evidence, never the oracle or future replies.
          const evidence = observations.map(({ x, y }) => ({ x: x.slice(), y: y.slice() }));
          const proposed = doubt({ current, observations: evidence });
          if (!Array.isArray(proposed) || proposed.length > 64) fail("提案は一度に64本までの配列です");
          const allowed = inputs.filter(permitted);
          const accepted = [candidates.find(c => c.id === current)];
          for (const alt of proposed) {
            if (!alt || typeof alt.id !== "string" || !alt.id || typeof alt.fn !== "function") fail("提案に名と予測関数が必要です");
            let reason;
            if (candidates.some(c => c.id === alt.id)) reason = "duplicate";
            else if (!distinguish([alt], observations, [], { tol }).remaining.length) reason = "contradiction";
            else if (accepted.some(c => !distinguish([c, alt], observations, allowed, { tol }).probe)) {
              reason = "inseparable";
            }
            if (reason) audit.rejected.push({ id: alt.id, reason });
            else {
              candidates.push(alt);
              accepted.push(alt);
              audit.added.push(alt.id);
            }
          }
          if (audit.added.length) {
            decided = null;
            compare();
          }
          break;
        }
        case "ミ":
          if (!candidates.length && !seen.length) break; // Pure noeme composition
          if (!received) fail("まずイで見本を受け取ってください");
          result = inspect(inputs.filter(permitted));
          pending = result.probe;
          event.probe = pending;
          break;
        case "テ":
          event.snapshot = { gates: state.gates, calls: [...state.trace], observations: observations.length };
          break;
        case "バ":
          if (["idle", "received"].includes(result.status)) fail("先にレかミで候補を調べてください");
          decided = result.status === "unique";
          event.decided = decided;
          next = decided ? node.left : node.right;
          break;
        case "シ":
          output.push(node.text);
          event.text = node.text;
          break;
        case "ナ":
          if (names.has(node.name)) fail("同じ名が二つあります「" + node.name + "」");
          names.set(node.name, node.body);
          event.name = node.name;
          break;
        case "ヨ":
          if (!names.has(node.name)) fail("まだ名のない手順「" + node.name + "」");
          if (stack.includes(node.name)) fail("呼び出しが循環しています「" + node.name + "」");
          event.name = node.name;
          next = names.get(node.name);
          break;
        case "ユ":
          next = [...node.right, ...node.left];
          break;
      }
      event.remaining = result.remaining;
      event.status = result.status;
      if (next) {
        if (op === "ヨ") stack.push(node.name);
        execute(next, depth + 1);
        if (op === "ヨ") stack.pop();
      }
    }
  }
  execute(program);
  return { state, trace, observations, result, decided, output, paused };
}
