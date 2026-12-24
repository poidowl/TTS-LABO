// Public, hand-authored voices. node concepts/genesis/fluency/bench.mjs [--rows] [--motion]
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
    const rows = lines.map(text => {
      const takes = compare(text,{lang});
      const row = summary(takes);
      if (process.argv.includes("--motion")) {
        for (const key of ["v","a","j"]) {
          const tracks = Object.values(takes).map(t => t.measured.trajectory);
          const common = tracks[0].map((_,i)=>i).filter(i=>tracks.every(t=>Number.isFinite(t[i][key])));
          row[key] = { count:common.length, rms:tracks.map(t=>common.length ?
            Math.sqrt(common.reduce((s,i)=>s+t[i][key]**2,0)/common.length) : null) };
        }
      }
      return row;
    });
    if (process.argv.includes("--rows")) for (const row of rows) console.log(JSON.stringify({set,...row}));
    const totals = { set, lang, lines:lines.length, order:["original","retimed","guarded"] };
    for (const key of ["margins","revised","vetoed"]) totals[key] = rows.reduce((n,r) => n+r[key],0);
    const metrics = process.argv.includes("--motion") ? ["flux","vane","v","a","j"] : ["flux","vane"];
    for (const key of metrics) {
      const entries = rows.filter(r => r[key].count).map(r => r[key].means ?? r[key].rms);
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
