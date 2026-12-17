// Pinned research adapter. Keep the host's own 132-byte writer and decoder.
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {controls} from "./wisp.mjs";
import {ending} from "./turn.mjs";

export function r8(raw, {goals,kana,rules=[]}) {
  if (createHash("sha256").update(raw).digest("hex") !==
      "0c6ca47e6e9c41e39b31efaa0dda96293cbaf5f7a012b8d8d48d7cc2acc8c997")
    throw Error("Expected host at bd06fe1");
  const lo = raw.indexOf("const jawOpen =",raw.indexOf("// Demon-resolver rising"));
  const hi = raw.indexOf("return lin;",lo);
  // These oscillators also drive the vocal tract. Scale only their
  // contributions inside the additive high-band component.
  const high = raw.slice(lo,hi)
    .replace(/\bw[ABC]\b/g, x => "("+x+"*ctl.SWAY)")
    .replace("const diagSwirl =", "const diagSwirl = ctl.SWAY * (")
    .replace("2.7);","2.7));")
    .replace("const sylRise =", "const sylRise = ctl.RISE *")
    .replace(/const (jawOpen|tongueFront) = /g, "const $1 = ctl.COUPLE * ")
    .replace("lin += Math.pow", "lin += ctl.PRESENCE * Math.pow");
  const code = (raw.slice(0,lo)+high+raw.slice(hi,raw.indexOf("var line = process.argv")))
    .replace("tailAmt, isNasal) {","tailAmt, isNasal, ctl) {")
    .replace('end, v === "N")','end, v === "N", settingsByMora[i])')
    .replace("const origin = curve.length;", "const settingsByMora = controls(p.moras,rules), delta = ending(p,goals); const origin = curve.length;")
    .replace("const hz = baseHz * microPitch;", "const hz = baseHz * microPitch * 2**(delta[t]/12);");
  // Reuse the exact on-air gain and output framing, including the room floor.
  const tail = raw.slice(raw.indexOf("var y = decodeFs01Sparkless(koe,"))
    .replace("process.stdout.write(out);","return {koe,out};");
  const fn = new Function("require","ending","controls","goals","rules","readingInput",
    code+'\nconst {koe,trace}=grammar("AKINA 0.12\\nGAP 5\\nSAY "+readingInput,phones,voice,settings_default);\n'+tail);
  const {koe,out} = fn(createRequire(import.meta.url),ending,controls,goals,rules,kana);
  const pcm = out.subarray(4+4*out.readUInt32LE(0));
  const audio = Buffer.from("524946460000000057415645666d7420100000000100010080bb000000770100020010006461746100000000","hex");
  audio.writeUInt32LE(pcm.length+36,4);
  audio.writeUInt32LE(pcm.length,40);
  return {koe, out, audio:Buffer.concat([audio,pcm])};
}
