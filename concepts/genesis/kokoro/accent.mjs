// Convert an OpenJTalk accent phrase array into per-mora score controls.
// No dictionary, speaker data, synthesis backend or I/O is embedded here.
function check(ok) {
  if (!ok) throw new Error('Invalid accent phrase or rule table')
}

function describe(phrases) {
  check(Array.isArray(phrases) && phrases.length > 0 && phrases.length <= 360)
  const groups = [[]]
  let count = 0
  for (const ph of phrases) {
    check(ph && Array.isArray(ph.moras) && ph.moras.length)
    check(Number.isInteger(ph.accent) && ph.accent >= 0 && ph.accent <= ph.moras.length)
    count += ph.moras.length
    check(count <= 360)
    groups.at(-1).push(ph)
    if (ph.pause_mora) groups.push([])
  }
  return groups.flatMap((group, g) => {
    const run = group.flatMap((ph, ap) => ph.moras.map((m, mi) => {
      check(m && typeof m.text === 'string' && m.text.length > 0)
      check(typeof m.vowel === 'string' && m.vowel.length > 0)
      check(m.consonant == null || typeof m.consonant === 'string')
      const accent = ph.accent - 1
      const hi = Number(accent === 0 ? mi === 0 : mi > 0 && mi <= accent)
      return {con: m.consonant || '-', v: m.vowel, kana: m.text, hi, n: ph.moras.length,
        mi, accent, ap, aps: group.length, question: Number(Boolean(ph.is_interrogative)),
        final: Number(g === groups.length - 1)}
    }))
    return run.map((m, i) => ({...m, index:i, size:run.length,
      prior:run[i-1]?.hi ?? 0, nex:run[i+1]?.hi ?? 0}))
  })
}

function features(ms, i, sym) {
  const m = ms[i]
  const {mi:a, index:f, hi:h, con:pc, v:vo, ap, accent:acc} = m
  const b = m.n - 1 - a
  const l = m.size - 1 - f
  const prev = f ? ms[i-1].v : '#'
  const nextc = l ? ms[i+1].con : '#'
  const nx = l ? ms[i+1].v : '#'
  const pos = f / Math.max(m.size - 1, 1)
  // Preserve the training script's key spelling and summation order.
  const keys = [
    '*', 'v'+vo, 'c'+pc, 'prev'+prev, 'nxt'+nextc, 'nv'+nx,
    'voice'+Number(vo === 'I' || vo === 'U'), 'phone'+sym, 'unit'+pc+vo, 'join'+prev+pc,
    'accent'+(Math.abs(a-acc) <= 2 ? a-acc : 3), 'pos'+Math.min(a,3), 'rel'+Math.min(b,3),
    'rise'+h+m.prior, 'go'+h+m.nex, 'down'+(a===acc ? 'True' : 'False'),
    'type'+Math.min(acc,2), 'decl'+Math.min(ap,2), 'sLeft'+Math.min(f,3),
    'sRight'+Math.min(l,3), 'aclen'+Math.min(m.n,5), 'p'+h, 'probe'+m.question, 'group'+m.final
  ]
  if (!f) keys.push('first'+sym, 'init'+h)
  if (!l) keys.push('last'+sym, 'lastH'+h, 'lastV'+vo, 'question'+m.question)
  if (!a) keys.push('word'+h, 'breathe'+h+Math.min(ap,2))
  if (!b) keys.push('endA'+h)
  if (a===acc && l) keys.push('nuclear')
  if (!ap) keys.push('firstWord'+h)
  return {...Object.fromEntries(keys.map(k => [k,1])), phase:pos, remaining:1-pos,
    arch:4*pos*(1-pos), glen:m.size/8, nAP:m.aps/3, accentHeight:h*pos}
}

function apply(table, size, terms) {
  const out = Array(size).fill(0)
  check(table && Object.hasOwn(table, '*'))
  for (const [k,v] of Object.entries(terms)) {
    if (!Object.hasOwn(table, k)) continue
    const coeff = table[k]
    check(Array.isArray(coeff) && coeff.length === size && coeff.every(Number.isFinite))
    for (let i=0; i<size; i++) out[i] += coeff[i]*v
  }
  check(out.every(Number.isFinite))
  return out
}

function duration(table, ft, roleV) {
  const x = Math.exp(apply(table, 1, {...ft,roleV})[0])
  const t = x%1 === .5 ? 2*Math.round(x/2) : Math.round(x)
  check(Number.isSafeInteger(t) && t >= 0 && t <= 3000)
  return t
}

export function infer(phrases, rules) {
  const ms = describe(phrases)
  return ms.map((m,i) => {
    const ft = features(ms,i,m.v)
    return {vc:m.con, v:m.v, syll:m.kana, t:duration(rules.u,ft,1),
      pre:m.con==='-' ? 0 : duration(rules.u,features(ms,i,m.con),0),
      p:apply(rules.p,3,ft), hi:m.hi}
  })
}
