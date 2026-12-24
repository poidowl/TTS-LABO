// Run in a disposable directory containing the pinned tokiko checkout.
import { synthKuda, encodeWav } from './tokiko/kuda.mjs'
import { writeFileSync } from 'node:fs'
const lines = [
  'あおいそらに、しろいくもがうかんでいる。',
  'いえのまえに、おおきなきがあるよ。',
  'うみべのえきで、あさひをみよう。',
  'えほんをひらくと、うさぎがでてきた。',
  'おはよう、きょうもいいてんきだね。',
  'かぜがふいて、かみひこうきがとんだ。',
  'きいろいくつをはいて、こうえんまであるく。',
  'くるまのまどから、けしきがみえる。',
  'こねこがこっそり、さかなをみている。',
  'さくらのしたで、しゃしんをとろう。',
  'しずかなもりで、すずめのこえがした。',
  'せかいじゅうのそらを、たびしてみたいな。',
  'たまごをわって、ちいさなさらにならべた。',
  'つめたいみずを、てのひらですくう。',
  'とおくのやまで、なにかがひかった。',
  'にわにさいたぬれたはな、なんてきれいなの。',
  'ねずみのとなりで、のんびりねむる。',
  'はじめてのひこうき、ふわりとういた。',
  'へやのほうから、まあるいひかりがさす。',
  'みんなでむかえにいこう、もうすぐだよ。',
  'めがねをかけて、むずかしいほんをよむ。',
  'やわらかいゆきが、よるのまちにつもる。',
  'らいねんのはるに、りんごのはながさく。',
  'るすばんのれんしゅう、ろうかをはしる。',
  'わたしのかばん、どこにおいたかな？',
  'がらすのむこうに、ぎんいろのつきがでた。',
  'ぐんぐんのびる、げんきなごまのめ。',
  'ざっしにのった、ずっとまえのじぶん。',
  'ぜんぶのぞうが、だいすきなみずあそび。',
  'でんしゃのどあが、ゆっくりとひらく。',
  'ばすにのって、びじゅつかんまでいこう。',
  'ぶどうとべにいも、ぼうしもいれた。',
  'ぱんとぴーまん、ぷりんにぺんとぽすと。',
  'きゃくせきから、きゅうにおとがきこえた。',
  'しゃぼんだまが、しゅっとそらにきえた。',
  'ちゃいろいちょうちょが、ちゅうをまう。',
  'にゃんこといっしょに、ぎゅうにゅうをのむ。',
  'ひゃくにんのりょうりにんが、びっくりした。',
  'みょうなゆめをみたよ、りゅうがとんでた。',
  'ふしぎだね、もういちどためしてみよう。',
  'じゃあまたあした、ここであおうね。',
]
const chunks = []
let n = 0
function append(a) { chunks.push(a); n += a.length }
function gap() { append(new Float32Array(19200 + (480-n%480)%480)) }
function say(text, i) {
  const {samples,sr}=synthKuda(text,{preset:'Neon',seed:2024+i,srOut:48000})
  if(sr!==48000 || !samples.every(Number.isFinite)) throw Error(text)
  append(samples); gap()
}
gap()
lines.forEach(say)
const until = n/48000
gap()
const holdout = n/48000
say('あしたのあさ、どんなそらがみえるかな。',lines.length)
const audio = new Float32Array(n)
let offset=0
for(const a of chunks) { audio.set(a,offset); offset+=a.length }
writeFileSync('input.wav',encodeWav(audio,48000),{flag:'wx'})
console.log('--until',until,'--holdout',holdout)
