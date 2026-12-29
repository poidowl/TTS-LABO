/** Export actual synthesized sound and phone events for the VANE audit.
 * Use a new private directory. This does not alter a voice or a preset.
 */
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [, , root, out, text='あなたとまなぶ。なつのはな。'] = process.argv;
if (!root || !out) throw Error('node speak.mjs GENESIS_ROOT NEW_DIRECTORY [kana]');
const load = rel => import(pathToFileURL(resolve(root,rel)).href);
const {speakGenesis} = await load('concepts/genesis/quickstart/engine.mjs');
const {encodeWav} = await load('src/wav.mjs');
const {events,wav,sampleRate}=speakGenesis(text);
if (sampleRate!==48000 || !events?.length) throw Error('Expected Japanese events and 48 kHz output');
fs.mkdirSync(out,{mode:0o700});
fs.writeFileSync(resolve(out,'voice.wav'),Buffer.from(encodeWav(wav,sampleRate)),{mode:0o600});
fs.writeFileSync(resolve(out,'events.json'),JSON.stringify(events.map(({symbol,lo,hi,group})=>
  ({symbol,lo,hi,group})),null,2),{mode:0o600});
