const el = id => document.getElementById(id)
const player = el('player'), file = el('file'), go = el('go')
for (const key of ['revision','renderer']) el(key).textContent = Genesis[key]
let version = 0
function invalidate() {
  version++
  player.pause()
  if (player.hasAttribute('src')) URL.revokeObjectURL(player.src)
  player.removeAttribute('src')
  player.load()
  el('time').textContent = el('hash').textContent = '—'
  el('voice').textContent = file.files[0]?.name || 'tokiko · Neon 由来の規則表'
  el('about').hidden = Boolean(file.files[0])
  el('message').textContent = '合成後にプレーヤーで再生できます。'
}
file.onchange = el('kana').oninput = invalidate
el('reset').onclick = () => { file.value = ''; invalidate() }
go.onclick = async () => {
  invalidate()
  const request = version
  const text = el('kana').value.normalize('NFKC').trim()
  go.disabled = true
  el('message').textContent = '合成中…'
  try {
    if (!/^[ぁ-ゖァ-ヶー、。,.!?・\s]+$/u.test(text)) throw Error('読みをひらがなかカタカナで入力してください。')
    const bytes = file.files[0] ? await file.files[0].arrayBuffer()
      : new TextEncoder().encode(tokikoJSON)
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    if (request !== version) return
    el('hash').textContent = Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('')
    const model = JSON.parse(new TextDecoder().decode(bytes))
    const start = performance.now()
    const pcm = synth(text, model)
    el('time').textContent = (performance.now()-start).toFixed(1) + ' ms'
    player.src = URL.createObjectURL(new Blob([wav(pcm)], {type:'audio/wav'}))
    el('message').textContent = '合成できました。▶ で再生してください。'
  } catch (error) {
    if (request === version) el('message').textContent = '合成できません。' + error.message
  } finally { go.disabled = false }
}
