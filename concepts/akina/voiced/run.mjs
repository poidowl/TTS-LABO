import {r8} from "./r8.mjs";
// Private experiment adapter. Never edit the live host or load a voice atlas.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {ending,score} from "./turn.mjs";
import {wav} from "../v12/playback/render.mjs";

const [host,file,out] = process.argv.slice(2);
const raw = fs.readFileSync(host,"utf8");
const parsed = score(fs.readFileSync(file,"utf8"));
if (parsed.rules) {
  const {koe,audio} = r8(raw,parsed);
  fs.writeFileSync(out+".koe",koe,{flag:"wx"});
  fs.writeFileSync(out+".wav",audio,{flag:"wx"});
} else {
  if (createHash("sha256").update(raw).digest("hex") !==
    "bd832530f0ff6795d977b0dc2272fc3bb2e8f8532f9baf309c62125f0fc1ff1e")
    throw Error("Expected host at 108a3a6");
  const {goals,kana} = parsed;
  const code = raw.slice(0,raw.indexOf("var line = process.argv"))
    .replace("const origin = curve.length;", "const delta = ending(p, goals); const origin = curve.length;")
    .replace("const hz = profile.pitchHz", "const baseHz = profile.pitchHz")
    .replace("const share = voicedHere", "const hz = baseHz * 2**(delta[t]/12); const share = voicedHere");
  const render = new Function("require","ending","goals","readingInput",code+
    '\nconst result = grammar("AKINA 0.12\\nGAP 5\\nSAY "+readingInput, phones, voice, settings_default); return result.koe;');
  const koe = render(createRequire(import.meta.url),ending,goals,kana);
  fs.writeFileSync(out+".koe",koe,{flag:"wx"});
  fs.writeFileSync(out+".wav",wav(koe),{flag:"wx"});
}
