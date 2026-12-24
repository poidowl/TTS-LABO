import { plan, reference } from "./languages.mjs";
import { project, fitSpeaker } from "./profile.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import render from "../on_air/render-connected.cjs";
import { wav } from "../../akina/neon/audio.mjs";

// A hand-authored broad spectral tilt and two smooth resonances. The
// generator does not use the cosine basis fitted by the estimator.
export function artificial(lang) {
  const keys = lang === "en" ? ["AA1","AE1","AH0","EH1","IY1","UW1","AO1"]
    : [...(lang === "ca" ? "aeiouEO@" : "aeiou")];
  const phones = {};
  for (const key of keys) {
    const rows = reference(lang,key).map(row => {
      const out = row.slice(0,134);
      for (let j=0;j<129;j++) {
        const hz = j*93.75;
        out[j] += -4.5*hz/12000 + 3.5*Math.exp(-(((hz-3000)/1600)**2))
          - 1.8*Math.exp(-(((hz-1000)/800)**2));
      }
      out[130] += .04;
      out[131] -= .06;
      return out;
    });
    phones[key] = {rows,n:1};
  }
  return {lang, laws:{version:"aligned-1", lang, phones, baseHz:196}};
}

export function exampleSpeaker() {
  return fitSpeaker(["ja","en","es","ca"].map(artificial));
}

export function speak(lang,text,profile,{dialect}={}) {
  const score = plan(lang,text,{dialect});
  const frames = project(score.frames,profile);
  const pcm = render(Buffer.from(encode132(frames)));
  const {bytes,clipped} = wav(pcm);
  const peak = pcm.reduce((m,x) => Math.max(m,Math.abs(x)),0);
  if (!(peak > 0) || clipped) throw Error("Silent or clipped output");
  const sample_rows = score.events.map(e => [e.phone, (e.hi-e.lo)*480]);
  return {bytes, trace:{lang, ...(score.dialect && {dialect:score.dialect}),
    sample_rows, events:score.events, guesses:score.guesses,
    sampleRate:48000, frames:frames.length, peak, clipped, baseHz:profile.baseHz,
    usedFallback:profile.baseHz === null}};
}
