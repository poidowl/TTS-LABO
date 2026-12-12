import {readFileSync, writeFileSync} from 'node:fs';
import {renderKoeToWav} from '../carbon/koe_codec.mjs';
const y=renderKoeToWav(Uint8Array.from(readFileSync('Astra.koe')));
writeFileSync('AC.f64',Float64Array.from(y.pcm));
