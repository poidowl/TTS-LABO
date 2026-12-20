'use strict'
// Runtime counterpart of ../sieve.py. Frequency, phase and duration stay in FS01.
const edges = [400, 750, 1200, 1800, 2700, 4000, 6500]
const clamp = (x, bound) => Math.max(-bound, Math.min(bound, x))
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const dot = (a, b) => a.reduce((sum, x, i) => sum + x*b[i], 0)

function validate(m) {
  const vector = (a, n) => Array.isArray(a) && a.length === n &&
    a.every(x => Number.isFinite(x) && Math.abs(x) <= 1000)
  if (m.format !== 'nukumi-sieve-1' || !vector(m.center, 16) || !vector(m.contour, 16) ||
      !vector(m.tolerance, 16) || m.tolerance.some(x => x < 0) ||
      !Array.isArray(m.axes) || !m.axes.length || m.axes.length > 12 ||
      !m.axes.every(a => vector(a, 16)) || !Array.isArray(m.bounds) || m.bounds.length !== 2 ||
      !m.bounds.every(b => vector(b, m.axes.length)) ||
      m.bounds[0].some((lo, i) => lo > m.bounds[1][i])) throw Error('invalid sieve model')
}

function project(shape, model) {
  const x = shape.map((value, i) => value - model.center[i])
  const residual = x.slice()
  const shift = Array(16).fill(0)
  model.axes.forEach((axis, k) => {
    const z = dot(x, axis)
    const change = Math.max(model.bounds[0][k], Math.min(model.bounds[1][k], z)) - z
    for (let i = 0; i < 16; i++) {
      shift[i] += change * axis[i]
      residual[i] -= z * axis[i]
    }
  })
  return shift.map((d, i) => d + clamp(residual[i], model.tolerance[i]) - residual[i])
}

function analyze(code, offset, model) {
  const energy = Array(16).fill(0)
  const slots = []
  for (let i = 0; i < 60; i++) {
    const at = offset + (i < 24 ? 4*i + 2 : 96 + i - 24)
    if (!code[at]) continue
    const hz = i < 24 ? code.readUInt16LE(at-2)/4 : 400*30**((i-24+0.5)/36)-200
    let band = 0
    while (band < edges.length && hz > edges[band]) band++
    if (i >= 24) band += 8
    energy[band] += 10**((code[at]-210)/20)
    slots.push({ at, band })
  }
  const total = energy.reduce((a,b) => a+b, 0)
  if (total <= 1e-6 || energy.slice(0,8).reduce((a,b) => a+b, 0) <= total/2) return null
  const shift = project(energy.map(e => 10*Math.log10(Math.max(e/total, 1e-6))), model)
  return { level: 10*Math.log10(total), slots, shift, gain: 0 }
}

function dynamics(run, contour) {
  if (run.length < 8) return
  const levels = run.map(row => row.level)
  if (Math.max(...levels)-Math.min(...levels) < 1.5) {
    const arc = levels.map((_, i) => {
      const x = i*15/(levels.length-1)
      const k = Math.min(14, Math.floor(x))
      return contour[k] + (x-k)*(contour[k+1]-contour[k])
    })
    const avg = mean(arc)
    run.forEach((row, i) => { row.gain = clamp(arc[i]-avg, 4) })
  } else {
    for (let i = 1; i < run.length-1; i++) {
      const jump = levels.slice(i-1, i+2).sort((a,b) => a-b)[1] - levels[i]
      if (Math.abs(jump) > 9) run[i].gain = jump
    }
  }
}

function restore(code, model) {
  validate(model)
  const out = Buffer.from(code)
  let run = []
  for (let offset = 16; offset <= code.length; offset += 132) {
    const row = offset < code.length ? analyze(code, offset, model) : null
    if (row) {
      run.push(row)
      continue
    }
    dynamics(run, model.contour)
    for (const frame of run) {
      for (const { at, band } of frame.slots) {
        const value = code[at] + 1.5*clamp(frame.shift[band]+frame.gain, 8)
        const base = Math.floor(value)
        const rounded = value-base === 0.5 ? base + base%2 : Math.round(value)
        out[at] = Math.max(1, Math.min(255, rounded))
      }
    }
    run = []
  }
  return out
}
module.exports = { restore }
