/** ツゲル。場面ごとに一語を選ぶのは LLM。読みを継いで札に記すのはヤマトコトバ。 */
import { runYamato } from "./yamato.mjs";
import { postJsonLoopback } from "./llm_bridge.mjs";

// These are possible readings for this word game, not etymologies.
const kotoba = {
  アメ: [["雨", "空から降る水"], ["飴", "甘い菓子"]],
  ウミ: [["海", "浜に波が寄せる広い水の場所"], ["生み", "命や物事を生み出す"]],
  カエル: [["帰る", "元の場所へ戻る"], ["変える", "状態を変化させる"]],
  カミ: [["神", "人が祈りを捧げる存在"], ["紙", "字を書く薄い紙"], ["髪", "頭の毛"]],
  キク: [["聞く", "耳で受け取る"], ["効く", "薬などが作用する"]],
  シルシ: [["印", "目印や記号"], ["験", "祈りの効き目、ご利益"]],
  ツゲル: [["継げる", "次の人や世代に受け渡せる"], ["告げる", "知らせを伝える"]],
  ナオス: [["直す", "壊れた物を修理する"], ["治す", "病気や傷を治療する"]],
  ハシ: [["橋", "川を渡るもの"], ["箸", "食べ物をつまむ道具"], ["端", "はしっこ"]],
  ミチ: [["道", "人の通るところ"], ["未知", "まだ知らないこと"]],
};

function entries(words) {
  const lexicon = new Map();
  for (const [kana, senses] of Object.entries(words)) {
    if (!/^[ァ-ヺ][ァ-ヺー]{0,31}$/u.test(kana) || !Array.isArray(senses) || !senses.length) {
      throw new Error("読みはカタカナで、各読みに語と説明を付けてください");
    }
    for (const sense of senses) {
      if (!Array.isArray(sense) || sense.length !== 2 ||
          !sense.every(x => typeof x === "string" && x.trim() && !/\p{C}/u.test(x))) {
        throw new Error("語と説明を一組ずつ書いてください");
      }
      const [word, gloss] = sense;
      if (lexicon.has(word)) throw new Error("同じ見出し語を二度使えません");
      lexicon.set(word, { kana, gloss });
    }
  }
  if (!lexicon.size) throw new Error("語がありません");
  return lexicon;
}

// Neither the paired scene, the other answer, nor the reading table enters a request.
export function makeTsugeruTrial(scenes, { words = kotoba, carry } = {}) {
  if (!Array.isArray(scenes) || !scenes.length || scenes.length > 8 ||
      !scenes.every(s => typeof s === "string" && s.trim() && s.length <= 2048)) {
    throw new Error("願いか場面を一つずつ、八つまで指定してください");
  }
  const lexicon = entries(words);
  if (carry !== undefined && ![...lexicon.values()].some(r => r.kana === carry)) {
    throw new Error("持ち込む札の読みが表にありません");
  }
  const system = '日本語のなぞなぞです。場面に最も合う単語を下の辞書から1つ選びます。答えは必ず {"word":"辞書の見出し語"} だけ。該当なしは {"word":null}。\n辞書\n' +
    [...lexicon.keys()].sort().map(w => "「" + w + "」 " + lexicon.get(w).gloss).join("\n");
  const inputs = scenes.slice();
  const prompts = inputs.map(scene => [
    { role: "system", content: system },
    { role: "user", content: carry ? "御札「" + carry + "」\n" + scene : scene },
  ]);
  function read(replies) {
    if (!Array.isArray(replies) || replies.length !== inputs.length) throw new Error("場面ごとに一つの返事が必要です");
    const readings = inputs.map((scene, i) => {
      const reply = replies[i];
      if (!reply || Object.keys(reply).length !== 1 || !Object.hasOwn(reply, "word") ||
          !(reply.word === null || typeof reply.word === "string")) throw new Error("返事は word 一つの JSON です");
      const word = reply.word;
      return { scene, word, kana: lexicon.get(word)?.kana ?? null };
    });
    const kana = carry ?? readings[0].kana;
    let status = readings.length > 1 ? "linked" : carry ? "received" : "single";
    if (readings.some(r => r.word === null)) status = "abstained";
    else if (readings.some(r => !r.kana)) status = "unlisted";
    else if (readings.some(r => r.kana !== kana)) status = "different";
    else if (readings.some((r, i) => i > 0 && r.word === readings[i - 1].word)) status = "repeated";
    // Only kana checked by entries() can enter the literal. Never evaluate a reply.
    const program = ["single", "linked", "received"].includes(status) ? "シ「" + kana + "」" : null;
    return { status, carry: carry ?? null, readings, program, shirushi: program ? runYamato(program).output[0] : null };
  }
  return { prompts, read };
}

export async function tsugeru(scenes, {
  model, endpoint = "http://127.0.0.1:11434/v1/chat/completions", words, carry, timeoutMs = 30000,
} = {}) {
  if (typeof model !== "string" || !model.trim()) throw new Error("ローカルのモデル名を --model で指定してください");
  const { prompts, read } = makeTsugeruTrial(scenes, { words, carry });
  const replies = [];
  for (const messages of prompts) {
    replies.push(await postJsonLoopback(endpoint, {
      model, messages, temperature: 0, max_tokens: 64, response_format: { type: "json_object" },
    }, timeoutMs));
  }
  return { model, ...read(replies) };
}
