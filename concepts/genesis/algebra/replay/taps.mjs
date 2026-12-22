// Research-only view of an exact local renderer revision. Its tracked bytes
// must stay frozen for the sealed fit. Insert read-only taps in a private copy,
// or bypass the edge flutter as a negative control.
// No user-supplied text is ever compiled.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseDm02Bytes, separateDm02 } from "../../../akina/neon/codec.mjs";

const source = readFileSync(new URL("../../../akina/neon/codec.mjs", import.meta.url), "utf8").replaceAll(
  "\r\n",
  "\n",
);
const expected = "310902383148829e26fa0f7122348068f105cfa67775352b0e606caabfb32d2a";
if (createHash("sha256").update(source).digest("hex") !== expected)
  throw Error("Confirm the local codec revision before instrumenting it");
function inject(src, anchor, suffix) {
  if (src.split(anchor).length !== 2) throw Error("Ambiguous renderer tap");
  return src.replace(anchor, () => anchor + "\n" + suffix + "\n");
}
let src = inject(source, "const totalSamples = nRows * hop;", "const probe = options.probe;");
src = inject(
  src,
  "const flatPitchAmt = clamp((1.6 - f0SpreadSt) / 1.2, 0, 1);",
  "probe.width=f0SpreadSt; probe.rescue=flatPitchAmt;",
);
src = inject(src, "smoothSpan(fF0, 2, 0.22);", "probe.smooth=Array.from(fF0);");
src = inject(src, "smoothSpan(fF0, 1, 0.20);", "probe.reshape=Array.from(fF0);");
src = inject(
  src,
  "const wFlt = clamp((0.18 - inEdgeRms) / 0.14, 0.0, 1.0) * synthW;",
  "probe.edges.push({a,b,inEdgeRms,wFlt}); if (options.noEdge) continue;",
);
src = inject(src, "const gauss = () => {", "probe.gaussianCount+=1;");
src = inject(src, "const baseIdx = i * hop;", "probe.draws[i]=probe.gaussianCount;");
src = inject(
  src,
  "const dTau = dPhi * cycDtScale * (1.0 + jitCur) * invTwoPi;",
  "probe.osc[i]+=sr*dTau/hop;",
);
src = inject(src, "const theta = rng() * TWO_PI;", "if (bin===3) probe.angle[i]=theta;");
src = inject(
  src,
  "if (!stems) return out;",
  "probe.target=Array.from(fF0); probe.voiced=Array.from(fVoiced);",
);
const watched = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
export function watch(bytes, { noEdge = false, seed = 20260419, check = false } = {}) {
  const rows = parseDm02Bytes(bytes).rows;
  const zeros = () => Array(rows.length).fill(0);
  const probe = {
    gaussianCount: 0,
    draws: zeros(),
    edges: [],
    osc: zeros(),
    angle: Array(rows.length).fill(null),
  };
  const audio = watched.separateDm02(bytes, { probe, noEdge, seed });
  if (check) {
    if (noEdge) throw Error("Not an unmodified render");
    const ref = separateDm02(bytes, { seed });
    for (const k of ["out", ...Object.keys(audio.stems)]) {
      const a = k === "out" ? audio.out : audio.stems[k],
        b = k === "out" ? ref.out : ref.stems[k];
      if (!Buffer.from(a.buffer).equals(Buffer.from(b.buffer))) throw Error("Tap interfered with " + k);
    }
  }
  if (audio.clipSamples || !audio.out.every(Number.isFinite)) throw Error("Invalid level");
  return { probe, ...audio };
}
