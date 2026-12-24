// Only package the reviewed tokiko result. No automatic search for local laws.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const bytes = readFileSync(process.argv[2])
const expected = 'c8daa00e68ea067af42e00fa9f22987d10aeabe2b967a142e6b85416d3032349'
if (createHash('sha256').update(bytes).digest('hex') !== expected)
  throw Error('Expected the published tokiko Neon table. Nothing written.')
writeFileSync(new URL('tokiko.js', import.meta.url),
  '// MIT © 2026 poidowl · tokiko Neon (see TOKIKO-LICENSE.txt and README.md)\n' +
  'const tokikoJSON = ' + JSON.stringify(bytes.toString('utf8')) + '\n')
