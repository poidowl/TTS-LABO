// Read the selected, trusted Genesis revision without switching the user's checkout.
// Only source modules are copied. No utterances or rule tables reach the temp directory.
import {execFileSync} from "node:child_process";
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, dirname} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

export const PIN = "facddb21a15791d3cfc401433f353b44095f11de"; // Genesis #51
export const HISTORICAL = "95de50fc28e1a7d0fbc488581b0d55dee57a3029";
const root = fileURLToPath(new URL("../../", import.meta.url));
const git = (...args) => execFileSync("git", args, {
  cwd: root, encoding:"utf8", maxBuffer: 4 << 20, stdio:["ignore","pipe","pipe"],
  env:{...process.env, GIT_NO_LAZY_FETCH:"1"}
});
const neon = "concepts/akina/neon/";
const station = "concepts/genesis/";
const air = station + "on_air/";
const files = [
  ...["algebra","codec","direction","mind","resolver","score","voice"].map(n => neon+n+".mjs"),
  station+"algebra/desk-engine.mjs", station+"kokoro/station-score.mjs",
  ...["render","sieve","sparkless"].map(n => air+n+".cjs")
];
export async function withSource(ref, fn) {
  let sha;
  try {
    sha = git("rev-parse","--verify","--end-of-options",ref+"^{commit}").trim();
  } catch {
    const want = [PIN,HISTORICAL].includes(ref) ? ref : "Genesis";
    throw Error("Genesis の対象版がローカルにありません。git fetch origin "+want+" を実行し、取得した版を --ref で指定してください。");
  }
  const temp = mkdtempSync(join(tmpdir(),"voice-trace-"));
  try {
    const listing = new Set(git("ls-tree","-r","--name-only",sha,"--",neon,station).split("\n"));
    const optional = [air+"sparkless-connected.cjs",air+"render-connected.cjs"];
    const hasConnected = optional.every(p => listing.has(p));
    const sources = new Map();
    const copy = file => {
      if (!listing.has(file)) throw Error("対象版に "+file+" がありません。Genesis の版を指定してください。");
      const source = git("show",sha+":"+file);
      sources.set(file,source);
      mkdirSync(dirname(join(temp,file)),{recursive:true});
      writeFileSync(join(temp,file),source);
    };
    [...files,...(hasConnected ? optional : [])].forEach(copy);
    const load = p => import(pathToFileURL(join(temp,p)).href);
    const api = {
      sha, hasConnected,
      codec:await load(neon+"codec.mjs"),
      score:await load(neon+"score.mjs"),
      plan:await load(station+"kokoro/station-score.mjs"),
      voice:await load(neon+"voice.mjs"),
      desk:await load(station+"algebra/desk-engine.mjs"),
      spark:(await load(air+"sparkless.cjs")).default,
      render:(await load(air+"render.cjs")).default,
      connected:hasConnected ? (await load(air+"sparkless-connected.cjs")).default : null,
      renderConnected:hasConnected ? (await load(air+"render-connected.cjs")).default : null,
      dmSource:sources.get(neon+"codec.mjs"),
      fsSource:sources.get(air+"sparkless.cjs"),
      checkReference() {
        // The pinned independent trajectories and assertions shipped with Genesis.
        if (sha !== PIN) throw Error("人工波形の検算には既定版を使います");
        const dir = air+"buzz/";
        for (const name of ["analytic.mjs","breath.cjs","check.mjs","encoder.mjs","reference.mjs","vowels.mjs"])
          copy(dir+name);
        execFileSync(process.execPath,[join(temp,dir+"check.mjs")],{cwd:temp,stdio:"inherit"});
      }
    };
    return await fn(api);
  } finally {
    rmSync(temp,{recursive:true,force:true});
  }
}
