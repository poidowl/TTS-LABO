import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const runtime = fileURLToPath(new URL('../concepts/genesis/kokoro/runtime.mjs', import.meta.url));
test('station DM02 validates both pins but never reads fitted controls into its score', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dm02-invariant-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name, data) => {
    writeFileSync(join(dir, name), data);
    return createHash('sha256').update(data).digest('hex');
  };
  const render = (value, corrupt = false) => {
    const laws = put('voice.laws.json', value);
    const units = put('units.json', JSON.stringify({model:laws,unit:{height:value}}));
    return spawnSync(process.execPath, [runtime, '--dm02'], {
      env: { KOKORO_DIR:dir, KOKORO_LAWS_SHA256:corrupt ? units : laws, KOKORO_UNITS_SHA256:units },
      input: JSON.stringify({text:'きょー、あっけ', moras:['キョ','ー','ア','ッ','ケ']}),
      maxBuffer: 8 * 1024 * 1024
    });
  };
  const a = render('unparseable'), b = render('{"P":{"base":[999]},"A":null}');
  assert.equal(a.status, 0);
  assert.equal(b.status, 0);
  assert.equal(a.stdout.toString('ascii',0,4),'KKR1');
  assert.deepEqual(a.stdout,b.stdout);
  const bad = render('other', true);
  assert.notEqual(bad.status,0);
  assert.equal(bad.stdout.length,0);
});
