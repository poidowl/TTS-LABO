import test from "node:test";
import assert from "node:assert/strict";
import {rules,unit} from "./kokoro-fixture.mjs";
import {renderTitle} from "../concepts/genesis/kokoro/title.mjs";
const title="SEA OF THE STARS:Heldensagen von der Kosmosinsel";
const text="あ、えすいーえーおーえふてぃーえいちいーえすてぃーえーあーるえす、えいちいーえるでぃーいーえぬえすえーじーいーえぬぶいおーえぬでぃーいーあーるけーおーえすえむおーえすあいえぬえすいーえる。あ";
const moras=text.replace(/[ぁ-ゖ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+96)).match(/[ァ-ヶー]ィ?/gu);
const voice={model:rules,unit}, req={text,moras};
test("MC bilingual title retains the Japanese caption clock and both phone plans",()=>{
  const {pcm,marks,phones}=renderTitle(req,title,voice);
  assert.equal(marks.length,moras.length);
  assert.ok(pcm.some(x=>x) && pcm.every(Number.isFinite));
  assert.equal(phones.filter(e=>e.phone!=="SIL").map(e=>e.phone).join(" "), "S IY AH V DH AH S T AA R Z h ɛ l d ə n z aː g ə n f ɔ n d eː ɐ̯ k ɔ s m ɔ s ɪ n z ə l");
  const bytes=Buffer.from(text);
  for (const [i,m] of marks.entries()) {
    assert.ok(m.start<m.end && m.end<pcm.length/480 && (!i||marks[i-1].end<=m.start));
    assert.equal(bytes.subarray(m.from,m.to).toString().replace(/[ぁ-ゖ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+96)),moras[i]);
  }
  assert.ok(marks[0].cEnd && marks.at(-1).cEnd);
  assert.ok(marks.slice(1,-1).every(m=>m.cEnd===0));
  assert.equal(renderTitle(req,"Other:von der Erde",voice),undefined);
  assert.equal(renderTitle({...req,myna:{}},title,voice),undefined);
});
