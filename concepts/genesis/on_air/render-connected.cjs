'use strict'
// Station ABI 1: stdin = one 132-byte/frame FS01 utterance, stdout = Float32LE mono.
const fs = require('node:fs')
const decode = require('./sparkless-connected.cjs')
const { restore } = require('./sieve.cjs')

function render(code, model, fricativeFrames) {
  if (code.length < 148 || code.toString('ascii', 0, 4) !== 'FS01' ||
      code.readUInt32LE(4) !== 48000 || code.length !== 16 + 132 * code.readUInt32LE(12) ||
      Math.ceil(code.readUInt32LE(8) / 480) !== code.readUInt32LE(12)) {
    throw Error('invalid station FS01')
  }
  const pcm = decode(model ? restore(code, model) : code, { restartAfterRest: true, connectHarmonics: true, fricativeFrames })
  if (pcm.length !== code.readUInt32LE(8) || !pcm.every(Number.isFinite)) throw Error('invalid render')
  return pcm
}

if (require.main === module) {
  const model = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : null
  const pcm = render(fs.readFileSync(0), model)
  process.stdout.write(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))
}
module.exports = render
