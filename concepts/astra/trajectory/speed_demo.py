"""Build the private offline player for budget.py outputs."""
import sys,base64,json
from pathlib import Path

out=Path(sys.argv[1])
here=Path(__file__).resolve().parent
lines=['あした、あおいそらのしたで、またあおう。']+(here.parent/'flight/lines.txt').read_text().splitlines()
page="""<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bridge 02 · 文心局</title>
<style>STYLE select{width:100%;padding:12px;background:#19353e;color:inherit;font:inherit}button{width:100%;text-align:left}small{display:block}</style>
<b>文心局　 /　 BRIDGE 02</b><h1>ひとことに何秒かける？</h1>
<select id="pick" aria-label="台詞"></select>
<section><div id="plays"></div><audio controls id="audio"></audio></section>
<small>元のかな合成は初代互換版。下の3つは同じ経由点から再合成しています。尺を指定した2つは同じ音になる台詞もあります。2番と3番の実験文で速度制限が働きます。音量は生成時のままです。</small>
<script>
const lines=LINES, data=DATA, stats=STATS
const pick=document.querySelector('select'), plays=document.querySelector('#plays'), player=document.querySelector('audio')
lines.forEach((l,i)=>pick.add(new Option((i?i:'例')+'　'+l,i)))
function show(){
 player.pause();player.removeAttribute('src');player.load();plays.replaceChildren()
 const i=pick.selectedIndex
 for(const [j,name] of ['元のかな合成','経由点から尺を推定','文の尺を指定','文の尺を指定＋速度制限'].entries()){
  const b=document.createElement('button')
  b.textContent='▶　'+name+'　'+((j?stats[i][['free','plain','budget'][j-1]].frames:stats[i].ref)/100).toFixed(2)+' 秒'
  b.onclick=()=>{plays.querySelectorAll('button').forEach(v=>v.classList.toggle('on',v===b));player.src='data:audio/wav;base64,'+data[i][j];player.play()}
  plays.append(b)
 }
}
pick.onchange=show;show()
</script></html>"""
css=(here/'listen.html').read_text().split('<style>')[1].split('</style>')[0]
data=[[base64.b64encode((out/f'{i}{tag}.wav').read_bytes()).decode()
       for tag in ('','_free','_plain','_budget')] for i in range(len(lines))]
(out/'listen.html').write_text(page.replace('STYLE',css).replace('LINES',json.dumps(lines)).replace('STATS',(out/'budget.json').read_text()).replace('DATA',json.dumps(data)))
