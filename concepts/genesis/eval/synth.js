function synth(text, model) {
  if (model?.moraPlan || model?.moraNotes) throw Error('専用の読み解析を必要とする規則表には対応していません。')
  const score = Genesis.generate(text, model, {station:true})
  const friction = Genesis.friction(score, model.A)
  const code = new Genesis.Buffer(Genesis.encode132(score.frames))
  return Genesis.render(code, null, friction)
}

// 48 kHz mono, fixed full scale. No per-utterance normalization.
function wav(pcm) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const str = (i,s) => [...s].forEach((c,j) => v.setUint8(i+j,c.charCodeAt(0)))
  str(0,'RIFF')
  v.setUint32(4,v.byteLength-8,true)
  str(8,'WAVEfmt ')
  v.setUint32(16,16,true)
  v.setUint16(20,1,true)
  v.setUint16(22,1,true)
  v.setUint32(24,48000,true)
  v.setUint32(28,96000,true)
  v.setUint16(32,2,true)
  v.setUint16(34,16,true)
  str(36,'data')
  v.setUint32(40,pcm.length*2,true)
  pcm.forEach((x,i) => v.setInt16(44+2*i, Math.min(32767,Math.max(-32768,Math.round(x*32768))),true))
  return v.buffer
}
