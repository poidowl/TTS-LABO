// Usage: node run.mjs NEW-DIRECTORY [reading] [JSON controls]
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolve } from './resolve.mjs';
import { renderKoeToWav } from '../../koe/src/koe_codec.mjs';
import { renderKoeCarbon } from '../../../src/engines/carbon_koe.mjs';
import { encodeWav } from '../../../src/wav.mjs';
import { audit } from './audit.mjs';

const [out, text = 'あした、すきなけしきをみにいこう。', json = '{}'] = process.argv.slice(2);
if (!out) throw new Error('Provide a new output directory');
const { bytes, trace } = resolve(text, JSON.parse(json));
mkdirSync(out);
const put = (name, data) => writeFileSync(join(out, name), data, { flag: 'wx' });
put('voice.koe', bytes);
put('trace.json', JSON.stringify(trace, null, 2));
for (const [name, render] of Object.entries({ classic: renderKoeToWav, ring: renderKoeCarbon })) {
  const { pcm, sr } = render(bytes);
  const report = audit(pcm, sr);
  const gain = Math.min(0.88 / report.peak, 0.065 / report.rms);
  put(
    name + '.wav',
    encodeWav(
      pcm.map((x) => x * gain),
      sr,
    ),
  );
  console.log(name, { ...report, gain });
}
