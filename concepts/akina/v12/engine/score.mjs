// Kana front end for AKINA 0.12. Input is a reading.
import assert from "node:assert/strict";
const kana = (s) =>
  s
    .normalize("NFKC")
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96))
    .replaceAll("ヲ", "オ")
    .replaceAll("ヂ", "ジ")
    .replaceAll("ヅ", "ズ");
const vowels = { a: "ア", i: "イ", u: "ウ", e: "エ", o: "オ" };
export function parseReading(s, phones) {
  const k = kana(s).replace(/[\s・]/g, "");
  let g = [];
  for (let i = 0; i < k.length; i++) {
    let a = k[i];
    if (a === "ー") a = vowels[phones[g.at(-1)]?.[1]];
    else if (i + 1 < k.length && Object.hasOwn(phones, k.slice(i, i + 2))) {
      a = k.slice(i, i + 2);
      i++;
    }
    assert(a && Object.hasOwn(phones, a), "未対応の読み " + k.slice(i, i + 3));
    g.push(a);
  }
  assert(g.length && g.length <= 200, "1〜200モーラ");
  assert(g[0] !== "ン", "んで始まる句は未対応です");
  assert(
    g[0] !== "ッ" && g.at(-1) !== "ッ" && !g.join("").includes("ッッ"),
    "促音の位置",
  );
  return g;
}
export function parse(s, phones) {
  assert(s.length <= 32000, "入力が長すぎます");
  const lines = s
    .split(/\r?\n/)
    .map((x) => x.split("#")[0].trim())
    .filter(Boolean);
  const header = lines.shift();
  const joint = header === "AKINA 0.14";
  const intents = joint || header === "AKINA 0.13";
  const contextual = intents || header === "AKINA 0.12";
  const flowing = contextual || header === "AKINA 0.11";
  const spelling = flowing || header === "AKINA 0.10";
  const tied = spelling || header === "AKINA 0.9";
  const carryMode = tied || header === "AKINA 0.8";
  const modern = carryMode || header === "AKINA 0.7";
  assert(modern || header === "AKINA 0.6", "AKINA 0.12");
  let intent, goals;
  let scope = contextual ? "AUTO" : null;
  let bind = tied,
    carry = 0,
    lean = 0,
    toward,
    rhythm = 0;
  let rate = 1,
    gap = 14,
    aim = 1,
    level = 1;
  const ops = [];
  for (const line of lines) {
    const [op, ...args] = line.split(/\s+/);
    if (toward && op !== "SAY")
      throw Error("TOWARDの直後にSAYを書いてください");
    if ((intent || goals) && op !== "SAY" && !(joint && op === "INTENT")) throw Error("INTENT requires an immediate SAY");
    if (op === "INTENT" && intents) {
      const [goal, amount = "1"] = args;
      assert(args.length <= 2, line);
      if (joint && ["QUIET", "DICTION"].includes(goal)) {
        assert(!Object.hasOwn(goals ?? {}, goal), line);
        assert(Number(amount) >= 0 && Number(amount) <= 1, line);
        (goals ??= {})[goal] = Number(amount);
        continue;
      }
      assert(!intent && ["REACH", "LINGER"].includes(goal), line);
      assert(Number(amount) >= 0 && Number(amount) <= 1, line);
      intent = { goal, amount: Number(amount) };
    } else if (op === "CONTEXT") {
      assert(contextual && args.length === 1, "CONTEXT は 0.12 の指示です");
      assert(
        ["SHORT", "LONG", "AUTO"].includes(args[0]),
        "CONTEXT は SHORT、LONG、AUTO のいずれか",
      );
      scope = args[0];
    } else if (op === "TOWARD" && modern) {
      assert(args.length === 1 || args.length === 2, line);
      const g = parseReading(args[0], phones);
      const amount = Number(args[1] ?? 1);
      assert(
        g.length === 1 && Number.isFinite(amount) && amount >= 0 && amount <= 2,
        line,
      );
      toward = { g: g[0], amount };
    } else if (op === "SPELL" && spelling) {
      const text = args.join("").normalize("NFKC");
      assert(
        /^[あいうえおアイウエオ]+$/.test(text),
        "SPELLは五つの母音で書いてください",
      );
      const g = parseReading(text, phones);
      assert(
        g.every((x) => "アイウエオ".includes(x)),
        "SPELLは母音のみ",
      );
      ops.push({
        op: "say",
        g,
        rate,
        aim,
        level,
        lean: 0,
        rhythm: 0,
        bind: false,
        spell: true,
      });
    } else if (op === "SAY") {
      const text0 = args.join("").normalize("NFKC").replaceAll("〜", "~");
      if (intent) assert(text0.includes("~"), "INTENT requires a ~ boundary");
      if (text0.includes("~")) {
        assert(flowing, "~は AKINA 0.11 以降で使えます");
        const s = text0.replaceAll("・", "");
        assert(
          !/^~|~$|[、。,!！?？.~]~|~[、。,!！?？.~]/u.test(s),
          "~の両側にかなを書いてください",
        );
      }
      const parts = text0
        .replace(/([、。,!！?？.])+/gu, "$1")
        .split(/([、。,!！?？.~])/u);
      assert(
        parts
          .filter((_, i) => i % 2 === 0)
          .join("")
          .trim(),
        line,
      );
      const last = parts.findLastIndex((v, i) => !(i % 2) && !!v);
      for (let i = 0; i < parts.length; i += 2) {
        const text = parts[i];
        if (!text) continue;
        if (!text.replace(/[・\s]/g, "")) throw Error("読みを入れてください");
        const g = parseReading(text, phones);
        const point = i === last ? toward : undefined;
        if (point)
          assert(
            "aiueo".includes(phones[g.at(-1)][1]),
            "TOWARDは母音で終わる読みで使えます",
          );
        ops.push({
          op: "say",
          bind,
          ...(goals ? { goals } : {}),
          g,
          rate,
          aim,
          level,
          lean,
          rhythm,
          toward: point,
        });
        if (parts[i + 1] && parts[i + 2]) {
          if (parts[i + 1] === "~") {
            ops.push({ op: "rest", n: 0, tie: true, rate, scope, intent });
            continue;
          }
          const comma = /[、,]/.test(parts[i + 1]);
          const rest = { op: "rest", n: comma ? gap : 23 };
          if (carry && comma) rest.carry = carry;
          ops.push(rest);
        }
      }
      goals = undefined;
      intent = undefined;
      toward = undefined;
    } else {
      const n = Number(args[0]);
      assert(args.length === 1 && Number.isFinite(n), line);
      if (op === "CLOSURE" && tied) {
        assert(n === 0 || n === 1, line);
        bind = Boolean(n);
      } else if (op === "CARRY" && carryMode) {
        assert(n >= 0 && n <= 1, line);
        carry = n;
      } else if (op === "RHYTHM" && modern) {
        assert(n >= 0 && n <= 1, line);
        rhythm = n;
      } else if (op === "LEAN" && modern) {
        assert(n >= 0 && n <= 2, line);
        lean = n;
      } else if (op === "REST") {
        assert(Number.isInteger(n) && n >= 0 && n <= 2000, line);
        ops.push({ op: "rest", n });
      } else if (op === "GAP") {
        // GAP controls only commas. A positive gap isolates the two clauses.
        assert(Number.isInteger(n) && n >= 1 && n <= 80, line);
        gap = n;
      } else if (op === "RATE") {
        assert(n >= 0.65 && n <= 1.45, line);
        rate = n;
      } else if (op === "AIM") {
        assert(n >= 0 && n <= 2, line);
        aim = n;
      } else if (op === "LEVEL") {
        assert(n >= 0 && n <= 2, line);
        level = n;
      } else throw Error("不明な命令 " + op);
    }
  }
  assert(
    ops.some((x) => x.op === "say"),
    "SAYまたはSPELLが必要",
  );
  assert(
    ops.reduce((x, p) => x + (p.g?.length ?? 0), 0) <= 500 &&
      ops.reduce((x, p) => x + (p.n ?? 0), 0) <= 6000,
  );
  assert(!intent && !goals, "INTENT requires SAY");
  assert(!toward, "TOWARDの後にSAYが必要です");
  // All connected chunks go through one search. The mark counts moras,
  // not Unicode characters, so a small kana never becomes a new slot.
  const plan = [];
  for (let k = 0; k < ops.length; k++) {
    if (!ops[k].tie) {
      plan.push(ops[k]);
      continue;
    }
    const left = plan.at(-1),
      right = ops[++k];
    assert(
      left?.op === "say" && right?.op === "say",
      "~の両側にかなを書いてください",
    );
    (left.ties ??= []).push(left.g.length);
    if (ops[k - 1].intent)
      (left.intents ??= {})[left.g.length] = { ...ops[k - 1].intent };
    left.scope = ops[k - 1].scope;
    left.g.push(...right.g);
    left.toward = right.toward;
    assert(left.g.length <= 200, "つないだ句は200モーラ以内です");
  }
  return plan;
}
