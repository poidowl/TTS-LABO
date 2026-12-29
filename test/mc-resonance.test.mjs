import test from "node:test";
import assert from "node:assert/strict";
import {rules,unit} from "./kokoro-fixture.mjs";
import {renderTitle} from "../concepts/genesis/kokoro/title.mjs";
const title="SEA OF THE STARS:Heldensagen von der Kosmosinsel";
const text="あ、えすいーえーおーえふてぃーえいちいーえすてぃーえーあーるえす、えいちいーえるでぃーいーえぬえすえーじーいーえぬぶいおーえぬでぃーいーあーるけーおーえすえむおーえすあいえぬえすいーえる。あ";
const moras=text.replace(/[ぁ-ゖ]/gu,c=>String.fromCharCode(c.charCodeAt(0)+96)).match(/[ァ-ヶー]ィ?/gu);
const req={text,moras};
import {resonance,applyResonance} from "../concepts/genesis/algebra/replay/resonance.mjs";
import {project} from "../concepts/genesis/shared/profile.mjs";
test("resonance keeps the station plan and only touches vowel interiors",()=>{
  const model=structuredClone(rules);
  model.A.targets.o=model.A.targets.e;
  model.A.targets.u=model.A.targets.i;
  const r=resonance(model), v={model,unit};
  const before=renderTitle(req,title,v);
  let changed=0;
  const after=renderTitle(req,title,v,(score,p)=>{
    const b=project(score.frames,p), d=applyResonance(score,p,r);
    for(const e of score.events) for(let i=e.lo;i<e.hi;i++){
      if(!b[i]||!["IY","AH","AA","EH","AO","EY","IH"].includes(e.phone)||i<e.lo+2||i>=e.hi-2)
        assert.deepEqual(d[i],b[i]);
      else {
        assert.equal(d[i].hz,b[i].hz);
        assert.deepEqual(d[i].row.slice(129),b[i].row.slice(129));
        if(d[i].row.some((x,j)=>x!==b[i].row[j]))changed++;
      }
    }
    return d;
  });
  assert.ok(changed);
  assert.deepEqual(after.marks,before.marks);
  assert.deepEqual(after.phones,before.phones);
  assert.equal(after.pcm.length,before.pcm.length);
  assert.ok(after.pcm.some((x,i)=>x!==before.pcm[i]));
});
