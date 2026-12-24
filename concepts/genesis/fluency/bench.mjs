// Public, hand-authored voices. node concepts/genesis/fluency/bench.mjs [--rows]
import { compare, summary } from "./compare.mjs";
const samples = {
  ja: ["おかえり", "よかった", "ただいま", "きっと、だいじょうぶ？", "おはようございます", "ありがとうございます",
    "あたまにほんをのせて、ゆっくりあるいてみよう。", "ほしのひかり、すこしずつ、ちかづいてきたよ。",
    "あめのなかを、あるいてかえろう。", "おはよう。きょうもいいてんきだね。", "きれいなあおいそら。", "なにをみてるの？"],
  en: ["Welcome home.", "Nice to see you.", "Thank you.", "Good to see you.", "I wanted the blue one.",
    "You are coming home.", "Can you read the little blue book?", "Are you on your way home?", "You are here.",
    "I want to walk with you.", "I know you are there.", "Hello, everyone."],
};
const unseen = {
  ja: ["おなかがすいたね。", "さかなのむれが、みぎにまがった。", "もういちど、おねがいします。", "あしたもここであおう。",
    "おおきなこえで、なまえをよんだ。", "わすれものはありませんか？", "このさき、みちがせまくなるよ。", "いっしょに、うみにいこうよ。"],
  en: ["Hello, how are you?", "We can see the moon.", "Please come here.", "I am on my way.",
    "Is that your book?", "You have a beautiful voice.", "It is a nice day.", "Take a little time."],
};
for (const [set, group] of Object.entries({development:samples,additional:unseen})) {
  for (const [lang, lines] of Object.entries(group)) {
    const rows = lines.map(text => summary(compare(text,{lang})));
    if (process.argv.includes("--rows")) for (const row of rows) console.log(JSON.stringify({set,...row}));
    const totals = { set, lang, lines:lines.length, order:["original","retimed","guarded"] };
    for (const key of ["margins","revised","vetoed"]) totals[key] = rows.reduce((n,r) => n+r[key],0);
    for (const key of ["flux","vane"]) {
      const entries = rows.filter(r => r[key].count).map(r => r[key].means);
      const lower = i => entries.filter(v => v[2] < v[i]).length;
      const higher = i => entries.filter(v => v[2] > v[i]).length;
      totals[key] = {
        n:entries.length,
        means:totals.order.map((_,i) => entries.length ? entries.reduce((s,v) => s+v[i],0)/entries.length : null),
        lowerVsOriginal:lower(0), higherVsOriginal:higher(0), lowerVsRetimed:lower(1), higherVsRetimed:higher(1),
      };
    }
    console.log(JSON.stringify(totals));
  }
}
