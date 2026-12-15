import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {buildDesk} from './desk.mjs';
test('Local desk bundles a single slider and parses as a standalone script',()=>{
  const h=buildDesk();
  const src=h.match(/<script>([\s\S]*?)<\/script>/g);
  assert.equal(src.length,1);
  const js=src[0].slice(8,-9);
  assert.doesNotThrow(()=>new Script(js));
  assert.ok(h.includes('MIT License'));
  assert.ok(h.includes("default-src 'none'"));
  assert.equal(h.match(/type="range"/g).length,1);
  assert.ok(!/\b(?:fetch|eval|import|require)\s*\(/.test(js));
});
