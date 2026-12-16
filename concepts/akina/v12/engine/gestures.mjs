// The compiler never opens a WAV. The decoder only consumes FS01.
import { motion } from "./motion.mjs";
import { emit } from "./air.mjs";
import { carry } from "./pause.mjs";
import { point } from "./point.mjs";
export function compile(src, atlas, params = {}) {
  const { curve, trace, localRows } = motion(src, atlas, params);
  if (curve.length < 2 || curve.length > 15000)
    throw new Error("全長が範囲外です");
  // Do not propagate a change of atom phase past a completed tie.
  const phaseReset = [];
  for (const e of trace) if(e.tie){
    const {left,right,span}=e.tie;
    phaseReset[e.from+left+right+span]=true;
  }
  const koe = emit(curve, atlas.centres, { ...params, localRows, phaseReset });
  carry(koe, curve, trace, atlas, params);
  point(koe, trace, atlas, params);
  return { koe, trace, rows: curve.length };
}
