/**
 * Standalone Repository Packer for Genesis Quickstart.
 * Copies the exact minimal zero-dependency pure-JS closure (0 B WASM,
 * 0 B human recordings, 0 B neural weights, 0 B Python packages) into a target
 * directory matching `poidowl/genesis`.
 *
 * Sole vocalization path:
 *   distilled `orphan.voicelaws.json` (524.25s synthetic AA-battery corpus)
 *     -> golden-angle FS01 (132 B / 10 ms) -> unmodified Sparkless v2
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

export const STANDALONE_FILES = Object.freeze([
  // Leaf DSP, codec & anti-Goodhart ear meters
  "src/wav.mjs",
  "src/mimi_audit.mjs",
  "src/cross_band_link.mjs",
  // FS01/132 + Sparkless codecs
  "neon/fs01/fs01_codec.mjs",
  "neon/fs01/sparkless.mjs",
  // AKINA NEON shared kana resolver / algebra modules required by operators
  "concepts/akina/neon/algebra.mjs",
  "concepts/akina/neon/audio.mjs",
  "concepts/akina/neon/codec.mjs",
  "concepts/akina/neon/direction.mjs",
  "concepts/akina/neon/mind.mjs",
  "concepts/akina/neon/resolver.mjs",
  "concepts/akina/neon/score.mjs",
  // On-air Sparkless/FS01 runtime
  "concepts/genesis/on_air/render.cjs",
  "concepts/genesis/on_air/sieve.cjs",
  "concepts/genesis/on_air/sparkless.cjs",
  "concepts/genesis/algebra/desk-engine.mjs",
  // Vocal Operator Algebra, VesselOp Lie group & g_vessel tangent flows
  "concepts/genesis/operators/algebra.mjs",
  "concepts/genesis/operators/utterance.mjs",
  "concepts/genesis/operators/projections.mjs",
  "concepts/genesis/operators/inverse.mjs",
  "concepts/genesis/operators/vessel.mjs",
  "concepts/genesis/operators/vessel_flow.mjs",
  "concepts/genesis/operators/cli.mjs",
  "concepts/genesis/operators/index.mjs",
  // Generalized Law-Discovery, Algebra Forge & Anti-Goodhart Engine
  "concepts/genesis/discovery/expr.mjs",
  "concepts/genesis/discovery/core.mjs",
  "concepts/genesis/discovery/algebra_forge.mjs",
  "concepts/genesis/discovery/proposers.mjs",
  "concepts/genesis/discovery/vocal_domain.mjs",
  "concepts/genesis/discovery/dynamics_domain.mjs",
  "concepts/genesis/discovery/bytecode.mjs",
  "concepts/genesis/discovery/cli.mjs",
  "concepts/genesis/discovery/index.mjs",
  // Quickstart unified package (Two-Tier: 524s pure-JS FS01 + Sparkless, 2.9KB QR GVOX DNA, Blood v0.0.23)
  "concepts/genesis/quickstart/phonology.mjs",
  "concepts/genesis/quickstart/fs01_vocalizer.mjs",
  "concepts/genesis/quickstart/voicelaws_fit.mjs",
  "concepts/genesis/quickstart/gvox.mjs",
  "concepts/genesis/quickstart/blood_bridge.mjs",
  "concepts/genesis/quickstart/reading.mjs",
  "concepts/genesis/quickstart/engine.mjs",
  "concepts/genesis/quickstart/pack.mjs",
  "concepts/genesis/quickstart/cli.mjs",
  "concepts/genesis/quickstart/index.mjs",
  "concepts/genesis/quickstart/README.md",
  "concepts/genesis/quickstart/presets/orphan.voicelaws.json",
  "concepts/genesis/quickstart/presets/orphan.gvox.txt",
  "concepts/genesis/quickstart/presets/orphan.vessel.json",
  "concepts/genesis/quickstart/presets/default.lawbook.json",
  "concepts/genesis/quickstart/presets/hidamari.vessel.json",
  "concepts/genesis/quickstart/web/index.html",
  // Optional native Blood v0.0.23 engine & exhaustive formal model checker
  "concepts/genesis/quickstart/blood/package.blood",
  "concepts/genesis/quickstart/blood/blood-lint.json",
  "concepts/genesis/quickstart/blood/README.md",
  "concepts/genesis/quickstart/blood/src/math_dsp.blood",
  "concepts/genesis/quickstart/blood/src/sparkless.blood",
  "concepts/genesis/quickstart/blood/src/gvox.blood",
  "concepts/genesis/quickstart/blood/src/japanese.blood",
  "concepts/genesis/quickstart/blood/src/bytecode_forge.blood",
  "concepts/genesis/quickstart/blood/src/vocal_forge.blood",
  "concepts/genesis/quickstart/blood/src/inverse.blood",
  "concepts/genesis/quickstart/blood/src/formal_verify.blood",
  "concepts/genesis/quickstart/blood/src/main.blood",
  "concepts/genesis/quickstart/blood/src/bgenesis_tests.blood",
]);

const ROOT_GENESIS_MJS = `#!/usr/bin/env node
import "./concepts/genesis/quickstart/cli.mjs";
`;

const ROOT_QUICKSTART_PY = `#!/usr/bin/env python3
"""Zero-venv, zero-pip, zero-network wrapper delegating directly to genesis.mjs."""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENTRY = ROOT / "genesis.mjs"


def main(argv):
    node = shutil.which("node")
    if not node:
        print(
            "エラー: Node.js 20 以上が必要です。 / Error: Node.js 20+ is required.",
            file=sys.stderr,
        )
        return 1
    args = argv[1:] or ["help"]
    return subprocess.call([node, str(ENTRY), *args])


if __name__ == "__main__":
    sys.exit(main(sys.argv))
`;

const ROOT_PACKAGE_JSON = {
  name: "genesis-voice",
  version: "2.8.2-operators",
  description:
    "Bloody Genesis (Two-Tier 2.8.2): 524s pure-JS FS01 + Sparkless v2 + Algebra Forge (Z^7 dim typecheck / Union-Find E-Graph / multivariable Clarke interval-dual prover) + VesselFlow Lie algebra + GVOX v1 QR DNA (<=2953 B) + GBC v2 closed-loop dual-autodiff forge + native Blood v0.0.23 engine, blind WAV inverse & production-connected 5-model exhaustive bounded model checker (0 WASM, 0 human recordings, default voice orphan, MIT)",
  type: "module",
  main: "./concepts/genesis/quickstart/index.mjs",
  bin: {
    genesis: "./genesis.mjs",
  },
  engines: {
    node: ">=20.0.0",
  },
  scripts: {
    say: "node genesis.mjs say",
    voices: "node genesis.mjs voices",
    domains: "node genesis.mjs domains",
    discover: "node genesis.mjs discover --mode ear --rounds 4 --out out/discovered.lawbook.json",
    test: "node --test test/quickstart.test.mjs",
  },
  license: "MIT",
  author: "poidowl",
};

const ROOT_GITIGNORE = `out/
.venv/
__pycache__/
*.pyc
*.wav
*.koe
*.koep
*.dm02
*.zip
`;

const ROOT_README = `# Genesis

**二段構え（Bloody Genesis \`2.8.2-operators\`）: 読める純 JS フロントドア × 代数鍛造所（厳密 \`Z^7\` 次元型検査・Union-Find E-Graph・多引数連鎖律区間双対公理証明） × リー代数 \`VesselFlow\` × \`GVOX\` 単一 QR 声ゲノム × \`GBC v2\` 閉ループ双対勾配バイトコード VM × ネイティブ \`Blood v0.0.23\` 音声逆変換＆本番直結 5 モデル有界網羅モデル検査**

ダウンロードして **1 コマンド打つだけ**で、純合成 96 文（**524.25 秒・人間録音 0 秒**）の倍音/息 2 系統分離から蒸留した本物の \`{ U, A, P }\` 規則表が、純 JS の **\`FS01 (132 B/10ms) + Sparkless v2\`**（既定ボイス **\`orphan\`**・48 kHz）で即座に鳴ります。
**必要なのは Node.js 20 以上だけ（\`npm install\` すら不要）。** WASM も、HuBERT も、PyWORLD も、C++ コンパイラも、外部音声ダウンロードも、\`.venv\` も一切いりません。\`Blood v0.0.23\` がある場合のみ、同じソースツリーからゼロ GC 48 kHz 合成・多島並列 \`vocal_operators\` 鍛造・盲目 WAV 逆変換 \`Phi^-1\`・本番関数直結の 5 モデル有界網羅モデル検査 \`bgenesis\` が解放されます。

**Requires only Node.js 20+ (zero \`npm install\`).** Two-Tier \`2.8.2-operators\` architecture: Tier 1 runs pure-JS **\`FS01 + Sparkless v2\`** backed by **524.25 s (0 s human recordings)** of readable \`{ U, A, P }\` laws (**\`orphan\`**, 48 kHz), plus **Algebra Forge** (strict \`Z^7\` dimensional unit typecheck across physical & vocal domains, Union-Find congruence-closure \`EGraph\`, collinear rule merge, macro-operator invention & certified multivariable Clarke interval-dual branch-and-bound axiom prover across all arguments of \`bell\`/\`clamp\`/\`step\`) and **Lie algebra tangent space \`VesselFlowOp\`** with lossless group-AST serialization. Tier 2 adds a **2,933 B single-QR voice genome (\`GVOX v1\`)**, **closed-loop differentiable 32-bit register bytecode forge (\`GBC v2\` 75-step ODE / vocal dual gradients + 2D Armijo line search + \`when\` guards + ring migration)**, and an optional native **\`Blood v0.0.23\`** engine with 48 kHz vocal forge, blind WAV inverse \`Phi^-1\`, and **5-model** production-connected exhaustive bounded model checking (finite-domain Kripke BFS + Tarjan bottom-SCC livelock liveness + fail-first mutation gates).

\`\`\`sh
git clone https://github.com/poidowl/genesis && cd genesis && node genesis.mjs say
\`\`\`

（従来の Python コマンド名でも、仮想環境・通信ゼロのまま即座に動きます / The Python wrapper also works instantly with zero venv or network:）

\`\`\`sh
python3 quickstart.py say
\`\`\`

## 二段構えの構成 / Two-Tier Architecture

| 段 / Tier | 層 / Layer | 配布物 / Shipped File | サイズ / Size | 中身 / Contents |
| --- | --- | --- | --- | --- |
| **Tier 1（読める玄関）** | 音素則・声・器・知 | \`presets/orphan.voicelaws.json\`, \`fs01_vocalizer.mjs\`, \`presets/default.lawbook.json\` | Pure JS / ~396 KB | **Node.js 20+ のみで即発声**。524.25 秒純合成蒸留 \`{ U, A, P }\` × 30 自由度リー群 \`VesselOp\` × 零 \`eval\` 記号 \`LawBook\` × \`FS01 (132 B/10ms) + Sparkless v2\`（WASM 0 B） |
| **Tier 1（代数鍛造所）** | \`Z^7\` 次元型・\`EGraph\`・区間証明 | \`concepts/genesis/discovery/algebra_forge.mjs\` | Pure JS | 厳密 \`Z^7\` 物理/音声次元型検査（Gate 1b）・Union-Find＋合同閉包 \`EGraph\` 等価飽和・共線ルール統合・マクロ演算子自動発明・多引数連鎖律 Clarke 区間双対分枝限定法による公理証明 |
| **Tier 1（時間変化流）** | リー代数接空間 \`g_vessel\` | \`concepts/genesis/operators/vessel_flow.mjs\` | Pure JS | \`log\` / \`exp\` / リー括弧 / 3 次 BCH / \`VesselFlowOp\` 点ごと群逆元・合成・部分群ベキ \`scale(k)\` 完全可逆 JSON 保存・盲目 PCM 接空間抽出・\`say --flow\` |
| **Tier 2（極限凝縮）** | 単一 QR 声 DNA \`GVOX v1\` | \`presets/orphan.gvox.txt\`, \`gvox.mjs\` | **2,933 B** (<= 2,953 B) | 396 KB の \`orphan\` 音素則＋器を **標準 QR コード 1 枚（Version-40-L）** に圧縮（135 分の 1・母音ゼロ 64 文字呪文・固有基底×リー群交配対応） |
| **Tier 2（閉ループ微分）** | バイトコード VM \`GBC v2\` | \`concepts/genesis/discovery/bytecode.mjs\` | Pure JS | 32 bit 固定長レジスタ VM＋75 ステップ閉ループ ODE / 音声双対勾配＋2D Armijo 直線探索＋条件ガード \`when\`＋交叉＋リング移住＋\`EGraph\` 逆コンパイル |
| **Tier 2（ネイティブ）** | \`Blood v0.0.23\` エンジン＆モデル検査 | \`concepts/genesis/quickstart/blood/\` | Pure Blood (任意) | ゼロ GC Sparkless・\`std.tasks\` 多島並列 \`GBC v2\` 鍛造（\`Z^4\` 次元検査＋Armijo 双対勾配）・盲目 WAV 逆変換 \`Phi^-1\`・**本番コード直結 5 モデル有界網羅モデル検査**（BFS＋Tarjan 終端 SCC 活性＋ミューテーション反証ゲート） |

## いろいろな使い方 / Commands

\`\`\`sh
# Tier 1: Node.js 20+ のみで即発声・ブレンド・リー代数フロー・因果トレース
node genesis.mjs say "あ'めがふって、き'くのはながさきました。" --voice orphan:0.6+yorukaze:0.4 --trace
node genesis.mjs say "こんにちは、じぇねしすです。" --flow whisper_attack:0.6+warm_sigh:0.4 --no-play

# Tier 1: 代数簡約（E-graph + 共線統合）＆マクロ演算子発明＋公理証明
node genesis.mjs discover --domain coupled_oscillator --rounds 5 --simplify --invent-algebra --out out/dynamics.lawbook.json --out-algebra out/dynamics.algebra.json

# Tier 2: 単一 QR 声ゲノム（2,933 B）で直接発声・検査・コンパイル・交配
node genesis.mjs say --voice presets/orphan.gvox.txt
node genesis.mjs genome inspect presets/orphan.gvox.txt
node genesis.mjs genome compile --voicelaws out/custom.voicelaws.json --name my_voice --out out/my.gvox.txt
node genesis.mjs genome breed presets/orphan.gvox.txt out/my.gvox.txt --mix 0.4 --mutate 0.05 --out out/child.gvox.txt

# Tier 2: GBC v2 微分可能バイトコード探索（リング移住）& E-graph 逆コンパイル
node genesis.mjs bytecode discover --domain coupled_oscillator --rounds 5 --islands 3 --out out/gbc.lawbook.json
node genesis.mjs bytecode discover --domain vocal_operators --mode ear --rounds 4 --islands 3 --out out/gbc-vocal.lawbook.json

# Tier 2 (Blood v0.0.23 導入環境): ネイティブゼロ GC 合成・音声/力学多島探索・盲目逆変換・5 モデル有界網羅モデル検査
node genesis.mjs blood status
node genesis.mjs blood verify
node genesis.mjs blood verify --mermaid
node genesis.mjs blood say --genome presets/orphan.gvox.txt --out out/bgenesis.wav --no-play
node genesis.mjs blood discover --domain coupled_oscillator --rounds 4 --islands 4 --pop 24 --out out/blood-gbc.lawbook.json
node genesis.mjs blood discover --domain vocal_operators --rounds 4 --islands 4 --pop 24 --out out/blood-vocal.lawbook.json
node genesis.mjs blood invert out/bgenesis.wav --name my_voice --out out/blood-inv.vessel.json
node genesis.mjs blood test

# 既存コマンド: WAV 適応・監査・テスト
node genesis.mjs fit /path/to/my-voice.wav --kana "さくらがさく" --name my_voice
node genesis.mjs inspect presets/orphan.voicelaws.json
npm test
\`\`\`

オフライン単一 HTML スタジオは \`web/index.html\` をブラウザで開くだけで動きます（CDN 不要・WebAudio 48 kHz）。

## クレジット・ライセンス / Credits & License

- エンジン元 / Upstream: [TTS-LABO](https://github.com/poidowl/TTS-LABO)（MIT, poidowl）
- 人間録音素材・WASM バイナリ・学習済みニューラルモデルへの依存なし / Zero bundled human recordings, WASM binaries, or neural model weights.
- MIT License — see [LICENSE](LICENSE).
`;

const ROOT_TEST_MJS = `import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  BUILT_IN_FLOWS,
  BUILT_IN_VESSELS,
  DEFAULT_GVOX_PATH,
  DEFAULT_SENTENCE,
  EGraph,
  GBC_GUARD,
  GBC_OP,
  VesselFlowOp,
  VesselTangent,
  alignTranscriptHsmm,
  auditOperatorAlgebra,
  auditVesselFlowPrivacy,
  breedGvox,
  canonicalizeLawExpr,
  checkDimensionalConsistency,
  computeCoupledEpisodeDualGradient,
  createDiscoveryDomain,
  createGbcDualVmState,
  createGbcProgram,
  decodeGvox,
  defaultEpisodesForDomain,
  discoverBytecodeLaws,
  discoverQuickstartLaws,
  encodeGvox,
  execGbcStepDual,
  executeLawBookProgram,
  fitLocalVoice,
  inventMacroOperators,
  listBuiltinVoices,
  listDiscoveryDomains,
  loadDefaultVessel,
  loadDefaultVoiceLaws,
  observePcm10ms,
  packInsn,
  proveOperatorAxioms,
  resolveQuickstartVessel,
  resolveVesselFlow,
  speakGenesis,
  transportVoiceLawsByVessel,
} from "../concepts/genesis/quickstart/index.mjs";
import { auditLawBook } from "../concepts/genesis/discovery/core.mjs";
import { VesselOp, vesselDistance } from "../concepts/genesis/operators/index.mjs";
import { encodeWav } from "../src/wav.mjs";

const BANNED_B64 = [
  "44Oe44K444Kr44Or",
  "44Of44Op44Kk",
  "bWFnaWNhbF9taXJhaQ==",
  "bWFnaWNhbC1taXJhaQ==",
  "bWFnaWNhbCBtaXJhaQ==",
  "bWlyYWk=",
  "44Of44Kv",
  "5Yid6Z+z",
  "bWlrdQ==",
  "YXNhZ2Flcmk=",
  "ZGFmdA==",
];

function walkFiles(root) {
  const out = [];
  const skip = new Set([".git", "node_modules", "out", ".venv", "__pycache__"]);
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (skip.has(ent.name)) continue;
    const full = path.join(root, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test("1. Instant zero-setup Genesis speaks via 524s full-discharge FS01 + Sparkless (orphan, MIMI=0, COHERENT>=0.80)", () => {
  const res = speakGenesis(DEFAULT_SENTENCE);
  assert.equal(res.vessel.name, "orphan");
  assert.equal(res.renderer, "fs01");
  assert.ok(res.trainingSeconds >= 500, "Expected >= 500s synthetic training");
  assert.equal(res.humanRecordingSeconds, 0);
  assert.equal(Buffer.from(res.fs01Bytes.subarray(0, 4)).toString("ascii"), "FS01");
  assert.ok(res.wav.length > 48000);
  assert.equal(res.lawBookAudit.ok, true);
  assert.ok(res.lawBookAudit.byteLength < 4096);
  assert.equal(res.vesselAudit.ok, true);
  assert.ok(res.vesselAudit.byteLength < 2048);
  assert.equal(res.metrics.mimiSolo, 0);
  assert.equal(res.metrics.crossBandLink.status, "COHERENT");
  assert.ok(res.metrics.crossBandLink.diffCosine >= 0.80, "Expected diffCosine >= 0.80");
  assert.ok(res.trace.some((t) => t.fired.length > 0));
  const laws = loadDefaultVoiceLaws();
  assert.equal(laws.meta.stemSeparated, true);
  assert.ok(laws.A.targets.a[3][129] < 0.08);
  assert.ok(laws.A.targets.a[3][132] > 0.75);
  const readmeTop = fs.readFileSync(path.resolve("README.md"), "utf8").split("\\n").slice(0, 25).join("\\n");
  assert.ok(readmeTop.includes("Node.js 20"), "Expected Node.js 20+ requirement in top 25 lines of README.md");
});

test("2. LawBook rules causally drive pitch arch, question rise, and ablation", () => {
  const withLaws = speakGenesis("あきなのこえ、きこえる？", { voice: "orphan", laws: "default" });
  const emptyLaws = speakGenesis("あきなのこえ、きこえる？", { voice: "orphan", laws: "empty" });
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_02_question_rise")));
  assert.ok(emptyLaws.trace.every((t) => t.fired.length === 0));
  assert.ok(withLaws.trace.at(-1).dSt > 2.5);
  assert.equal(emptyLaws.trace.at(-1).dSt, 0);
  assert.notDeepEqual(
    withLaws.trace.map((t) => t.hops),
    emptyLaws.trace.map((t) => t.hops),
  );
});

test("3. Vessel geodesic blends execute exclusively on FS01 + Sparkless and reject other backends", () => {
  assert.ok(listBuiltinVoices().length >= 7);
  const blended = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "orphan:0.6+yorukaze:0.4",
  });
  const baritone = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "haku_baritone",
  });
  const hidamari = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "hidamari",
  });
  assert.equal(blended.renderer, "fs01");
  assert.equal(baritone.renderer, "fs01");
  assert.equal(hidamari.renderer, "fs01");
  assert.ok(blended.wav.length > 24000);
  assert.ok(baritone.wav.length > 24000);
  assert.ok(hidamari.wav.length > 24000);
  assert.equal(blended.metrics.mimiSolo, 0);
  assert.equal(baritone.metrics.mimiSolo, 0);
  assert.throws(() => speakGenesis("テスト", { renderer: "crystal" }));
  assert.throws(() => speakGenesis("テスト", { renderer: "dm02" }));
});

test("4. Multi-WAV progressive fit extracts privacy-audited VesselOp, VoiceLaws, and LawBook with zero HuBERT/PyWORLD", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-standalone-fit-"));
  try {
    const k1 = "さくらがさく、かぜがふく。";
    const k2 = "あさひがひかり、こえがとどく。";
    const src1 = speakGenesis(k1, { voice: "suzume_bright" });
    const src2 = speakGenesis(k2, { voice: "suzume_bright" });
    const p1 = path.join(tmpDir, "clip1.wav");
    const p2 = path.join(tmpDir, "clip2.wav");
    fs.writeFileSync(p1, encodeWav(src1.wav, src1.sampleRate));
    fs.writeFileSync(p2, encodeWav(src2.wav, src2.sampleRate));

    const fitted = await fitLocalVoice([p1, p2], {
      kana: [k1, k2],
      name: "multi_roundtrip",
      rounds: 2,
    });
    assert.equal(fitted.clipCount, 2);
    assert.equal(fitted.vesselAudit.ok, true);
    assert.equal(fitted.lawBookAudit.ok, true);
    assert.equal(fitted.voiceLawsAudit.ok, true);
    assert.equal(fitted.voiceLaws.meta.rawAudioBytes, 0);
    assert.ok(fitted.alignmentSummary.alignedClips >= 2);

    const refined = await fitLocalVoice(p2, {
      baseVessel: fitted.vessel,
      baseVoiceLaws: fitted.voiceLaws,
      name: "refined_roundtrip",
      rounds: 0,
    });
    assert.equal(refined.vesselAudit.ok, true);
    assert.equal(refined.voiceLawsAudit.ok, true);
    assert.ok(vesselDistance(fitted.vessel, refined.vessel).total < 2.5);

    const replay = speakGenesis("このこえわ、きそくひょうおもとに、はっせいされています？", {
      voiceLaws: fitted.voiceLaws,
      vessel: fitted.vessel,
      lawBook: fitted.lawBook,
    });
    assert.equal(replay.renderer, "fs01");
    assert.ok(replay.wav.length > 12000);
    assert.equal(replay.metrics.mimiSolo, 0);
    const buf = Buffer.from(replay.fs01Bytes.buffer, replay.fs01Bytes.byteOffset, replay.fs01Bytes.byteLength);
    const f0s = [];
    for (let r = 0; r < (buf.length - 16) / 132; r++) {
      const f0 = buf.readUInt16LE(16 + r * 132) / 4.0;
      if (f0 >= 50 && buf[16 + r * 132 + 2] > 20 && buf[16 + r * 132 + 4] < 210) f0s.push(f0);
    }
    const spanSt = 12 * Math.log2(Math.max(...f0s) / Math.min(...f0s));
    assert.ok(Math.min(...f0s) >= 220 && Math.max(...f0s) <= 430, "Expected suzume_bright register");
    assert.ok(spanSt >= 3.0, "Expected fitted LawBook F0 span >= 3.0 st, got " + spanSt.toFixed(2));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("5. CLI genesis.mjs say --no-play executes cleanly in isolation", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-standalone-cli-"));
  try {
    const outWav = path.join(tmpDir, "out.wav");
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_TEST_CONTEXT;
    const out = execFileSync(
      process.execPath,
      [path.resolve("genesis.mjs"), "say", "--no-play", "--json", "--out", outWav],
      { env: cleanEnv, encoding: "utf8" },
    );
    const info = JSON.parse(out);
    assert.equal(info.vessel, "orphan");
    assert.equal(info.renderer, "fs01");
    assert.ok(info.trainingSeconds >= 500);
    assert.equal(info.humanRecordingSeconds, 0);
    assert.equal(info.mimiSolo, 0);
    assert.equal(info.crossBandLink.status, "COHERENT");
    assert.ok(info.crossBandLink.diffCosine >= 0.80);
    assert.ok(info.encodedBytes > 1000);
    assert.ok(fs.statSync(outWav).size > 44000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("6. Hygiene: zero WASM, zero Crystal leftovers, and zero legacy restricted names", () => {
  const files = walkFiles(process.cwd());
  const wasmOrCrystal = files
    .map((f) => path.relative(process.cwd(), f))
    .filter((rel) => /\\.wasm$/i.test(rel) || /orphan_crystal/i.test(rel));
  assert.deepEqual(wasmOrCrystal, [], "Unexpected WASM/Crystal leftover: " + wasmOrCrystal.join(", "));

  const banned = BANNED_B64.map((s) => Buffer.from(s, "base64").toString("utf8").toLowerCase());
  const hits = [];
  for (const file of files) {
    const buf = fs.readFileSync(file);
    const raw = buf.toString("latin1").toLowerCase();
    const utf8 = buf.toString("utf8").toLowerCase();
    for (const term of banned) {
      if (utf8.includes(term) || raw.includes(term)) {
        hits.push(path.relative(process.cwd(), file));
        break;
      }
    }
  }
  assert.deepEqual(hits, [], "Unexpected restricted name match in: " + hits.join(", "));
});

test("7. Monotonic unseen-holdout convergence via zero-HuBERT pure-JS HSMM + Empirical Bayes U/A/P fit", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-standalone-converge-"));
  try {
    const orphanLaws = loadDefaultVoiceLaws();
    const orphanVessel = loadDefaultVessel();
    const targetBaseVessel = resolveQuickstartVessel("haku_baritone");
    const targetLaws = transportVoiceLawsByVessel(
      orphanLaws,
      VesselOp.relative(orphanVessel, targetBaseVessel),
    );
    // Add phoneme-specific duration and spectral deviations distinct from global VesselOp
    for (const sym of ["a", "i", "u", "e", "o"]) {
      targetLaws.U.centres[sym] = Math.min(30, Math.round(targetLaws.U.centres[sym] * 1.25));
      for (let p = 0; p < 7; p++) {
        for (let k = 0; k < 129; k++) {
          targetLaws.A.targets[sym][p][k] += k < 25 ? 2.5 : k > 60 ? -3.0 : 0.0;
        }
      }
    }
    targetLaws.meta = {
      ...targetLaws.meta,
      anchorVessel: targetBaseVessel.toJSON(),
    };

    const trainKana = [
      "さくらのはなびらが、しずかなかわのおもてに、まいおちます。",
      "あさひがのぼり、やさしいかぜが、もりおわたりはじめました。",
      "きょうわ、おてんきがいいですね。いっしょにあるきましょう。",
      "ぬくもりのあるこえが、ほしのよるに、ひびきわたります。",
    ];
    const holdoutKana = "こんにちは、じぇねしすです。";

    const wavPaths = [];
    for (let i = 0; i < trainKana.length; i++) {
      const s = speakGenesis(trainKana[i], { voiceLaws: targetLaws });
      const p = path.join(tmpDir, \`t_\${i}.wav\`);
      fs.writeFileSync(p, encodeWav(s.wav, s.sampleRate));
      wavPaths.push(p);
    }

    const refHold = speakGenesis(holdoutKana, { voiceLaws: targetLaws });
    const refObs = observePcm10ms(refHold.wav);
    const alRef = alignTranscriptHsmm(holdoutKana, orphanLaws, refObs).aligned.filter((e) => e.group >= 0);

    const holdoutDist = (wav) => {
      const obs = observePcm10ms(wav);
      const alGen = alignTranscriptHsmm(holdoutKana, orphanLaws, obs).aligned.filter((e) => e.group >= 0);
      let sqSpec = 0;
      let cntSpec = 0;
      let sqF0 = 0;
      let cntF0 = 0;
      for (let m = 0; m < Math.min(alRef.length, alGen.length); m++) {
        const iR = Math.floor((alRef[m].obsLo + alRef[m].obsHi) / 2);
        const iG = Math.floor((alGen[m].obsLo + alGen[m].obsHi) / 2);
        for (let k = 1; k <= 105; k++) {
          const d = refObs.spec[iR][k] - obs.spec[iG][k];
          sqSpec += d * d;
          cntSpec++;
        }
        if (Number.isFinite(refObs.pitchSt[iR]) && Number.isFinite(obs.pitchSt[iG])) {
          const df = refObs.pitchSt[iR] - obs.pitchSt[iG];
          sqF0 += df * df;
          cntF0++;
        }
      }
      const specRmse = Math.sqrt(sqSpec / Math.max(1, cntSpec));
      const f0Rmse = Math.sqrt(sqF0 / Math.max(1, cntF0));
      return { specRmse, f0Rmse, score: specRmse + f0Rmse };
    };

    const fit1 = await fitLocalVoice(wavPaths.slice(0, 1), {
      kana: trainKana.slice(0, 1),
      name: "fit_1",
      rounds: 0,
    });
    const fit4 = await fitLocalVoice(wavPaths, {
      kana: trainKana,
      name: "fit_4",
      rounds: 0,
    });
    const fitStream = await fitLocalVoice(wavPaths.slice(1), {
      kana: trainKana.slice(1),
      baseVessel: fit1.vessel,
      baseVoiceLaws: fit1.voiceLaws,
      name: "fit_stream",
      rounds: 0,
    });

    assert.equal(fit4.voiceLawsAudit.ok, true);
    assert.equal(fitStream.voiceLawsAudit.ok, true);

    const g0 = speakGenesis(holdoutKana);
    const g1 = speakGenesis(holdoutKana, { voiceLaws: fit1.voiceLaws });
    const g4 = speakGenesis(holdoutKana, { voiceLaws: fit4.voiceLaws });
    const gS = speakGenesis(holdoutKana, { voiceLaws: fitStream.voiceLaws });

    assert.equal(g4.metrics.mimiSolo, 0);
    assert.equal(gS.metrics.mimiSolo, 0);

    const d0 = holdoutDist(g0.wav);
    const d1 = holdoutDist(g1.wav);
    const d4 = holdoutDist(g4.wav);
    const dS = holdoutDist(gS.wav);

    assert.ok(d1.score < d0.score, \`Expected 1 WAV closer than 0 WAVs (\${d1.score.toFixed(2)} < \${d0.score.toFixed(2)})\`);
    assert.ok(d4.score < d1.score, \`Expected 4 WAVs closer than 1 WAV (\${d4.score.toFixed(2)} < \${d1.score.toFixed(2)})\`);
    assert.ok(dS.score < d1.score, \`Expected continual 1->4 WAVs closer than 1 WAV (\${dS.score.toFixed(2)} < \${d1.score.toFixed(2)})\`);
    assert.equal(fit4.voiceLaws.meta.source, "local_wav_adaptation");
    assert.equal(fit4.voiceLaws.meta.humanRecordingSeconds, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("8. Phonological consecutive-devoicing guard, pitch-accent nucleus markers, and expanded kanji reading keep MIMI SOLO=0", () => {
  const torture = [
    "ぱぴぷぺぽと、たちつてとと、かきくけこお、かわいくはなします。",
    "すすきのはらが、ゆうひにてらされて、きんいろにうつくしくかがやきます。",
    "しゅっせきおとってから、あたらしいぷろじぇくとのはなしおはじめます。",
    "ぴかぴかのくつおはいて、がっこうのみちお、げんきにはしっていきます。",
    "せっけんでておあらって、たおるできれいにふいてから、しょくたくにつきます。",
  ];
  for (const s of torture) {
    const res = speakGenesis(s);
    assert.equal(res.metrics.mimiSolo, 0, \`Expected MIMI SOLO=0 on: \${s}\`);
    const nuclei = res.events.filter((e) => e.group >= 0 && "aiueoIUN".includes(e.symbol));
    for (let i = 1; i < nuclei.length; i++) {
      if (nuclei[i - 1].group === nuclei[i].group) {
        const bothDev =
          (nuclei[i - 1].symbol === "I" || nuclei[i - 1].symbol === "U") &&
          (nuclei[i].symbol === "I" || nuclei[i].symbol === "U");
        assert.equal(bothDev, false, \`Unexpected consecutive devoicing in \${s}\`);
      }
    }
  }

  const accA = speakGenesis("き'くのはな");
  const accB = speakGenesis("きく'おと");
  assert.equal(accA.metrics.mimiSolo, 0);
  assert.equal(accB.metrics.mimiSolo, 0);
  const kiA = accA.events.find((e) => e.kana === "き" && (e.symbol === "i" || e.symbol === "I"));
  const kiB = accB.events.find((e) => e.kana === "き" && (e.symbol === "i" || e.symbol === "I"));
  const kuB = accB.events.find((e) => e.kana === "く" && (e.symbol === "u" || e.symbol === "U"));
  assert.equal(kiA.symbol, "i");
  assert.equal(kiA.acc, true);
  assert.equal(kiB.symbol, "I");
  assert.equal(kuB.symbol, "u");
  assert.equal(kuB.acc, true);

  const kanji = speakGenesis("東京の青空は晴れです。人工知能と音声合成の研究開発！");
  assert.equal(kanji.metrics.mimiSolo, 0);
  assert.ok(kanji.reading.includes("とうきょう"));
  assert.ok(kanji.reading.includes("じんこうちのう"));
});

test("9. Multi-domain Anti-Goodhart discovery works on non-vocal coupled_oscillator and quickstart FS01 ear", async () => {
  const domains = listDiscoveryDomains().map((d) => d.name);
  assert.ok(domains.includes("vocal_operators"));
  assert.ok(domains.includes("coupled_oscillator"));

  const dyn = await discoverQuickstartLaws({ domain: "coupled_oscillator", rounds: 5 });
  assert.equal(dyn.audit.ok, true);
  assert.equal(dyn.lawBook.domain, "coupled_oscillator");
  assert.ok(dyn.lawBook.rules.length >= 1);
  assert.ok(dyn.final.holdoutLoss < dyn.baseline.holdoutLoss * 0.55);
  assert.equal(dyn.final.trainFalsifiers.ok, true);
  assert.equal(dyn.final.holdoutFalsifiers.ok, true);
  const dynExec = executeLawBookProgram(dyn.lawBook);
  assert.ok(dynExec.trace.length > 0);

  const qs = await discoverQuickstartLaws({ domain: "vocal_operators", mode: "quickstart", rounds: 3, maxFullEvalsPerRound: 3 });
  assert.equal(qs.audit.ok, true);
  assert.equal(qs.lawBook.metadata.baseline, "empty_prosody");
  assert.ok(qs.lawBook.rules.length >= 1);
  assert.equal(qs.final.trainFalsifiers.ok, true);
  assert.equal(qs.final.holdoutFalsifiers.ok, true);
  const spoken = speakGenesis("こんにちは、じぇねしすです。", { lawBook: qs.lawBook });
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");
});

test("10. Two-tier GVOX single-QR voice genome (<= 2953 B) & GBC register bytecode decompiler", () => {
  const g = decodeGvox(path.resolve("presets/orphan.gvox.txt"));
  assert.equal(g.audit.ok, true);
  assert.equal(g.audit.fitsSingleQr, true);
  assert.ok(g.audit.byteLength <= 2953);
  assert.equal(g.voiceLawsAudit.ok, true);

  const spoken = speakGenesis(DEFAULT_SENTENCE, { voice: "presets/orphan.gvox.txt" });
  assert.equal(spoken.metrics.mimiSolo, 0);
  assert.equal(spoken.metrics.crossBandLink.status, "COHERENT");

  const baritoneGenome = encodeGvox(loadDefaultVoiceLaws(), resolveQuickstartVessel("haku_baritone"), { name: "baritone_ref" });
  const child = breedGvox(DEFAULT_GVOX_PATH, baritoneGenome.spell, { mix: 0.4, mutate: 0.05, seed: 108, name: "orphan_child" });
  assert.equal(child.audit.fitsSingleQr, true);
  assert.ok(child.audit.byteLength <= 2953);
  const childSpoken = speakGenesis("こんにちは、じぇねしすです。", { voice: child.spell });
  assert.equal(childSpoken.metrics.mimiSolo, 0);

  const gbc = discoverBytecodeLaws(
    createDiscoveryDomain("coupled_oscillator"),
    defaultEpisodesForDomain("coupled_oscillator"),
    { rounds: 4, populationPerRound: 24, seed: 108 },
  );
  assert.equal(auditLawBook(gbc.lawBook.toJSON()).ok, true);
  assert.ok(gbc.lawBook.rules.length >= 1);
  assert.ok(gbc.final.holdoutLoss < gbc.baseline.holdoutLoss * 0.72);
});

test("11. 2.8.2-operators: Lie algebra g_vessel, lossless VesselFlowOp AST, Z^7 units, Union-Find EGraph, multivariable Clarke interval-dual prover, and closed-loop ODE dual gradients", () => {
  for (const v of [loadDefaultVessel(), ...Object.values(BUILT_IN_VESSELS)]) {
    const roundtrip = VesselTangent.log(v).exp(v.name);
    assert.ok(vesselDistance(v, roundtrip).total < 1e-10);
  }
  const X = new VesselTangent({ uLambda: 0.08, uAlpha: 0.14, uCavityCos: [0.22, -0.15, 0.1, -0.05], uPitchRange: 0.12 });
  const Y = new VesselTangent({ uLambda: -0.06, uAlpha: 0.09, uCavitySin: [0.09, -0.14, 0.08, -0.03], uBow: 0.35 });
  const Z = new VesselTangent({ uLambda: 0.05, uAlpha: -0.11, uCavityCos: [0.14, 0.09, -0.12, 0.02], uEnding: 0.28 });
  const jacobi = VesselTangent.bracket(X, VesselTangent.bracket(Y, Z))
    .add(VesselTangent.bracket(Y, VesselTangent.bracket(Z, X)))
    .add(VesselTangent.bracket(Z, VesselTangent.bracket(X, Y)));
  assert.ok(jacobi.norm() < 1e-13);

  const f = new VesselFlowOp({ name: "yorukaze_whisper", base: BUILT_IN_VESSELS.yorukaze, modes: BUILT_IN_FLOWS.whisper_attack.modes });
  const g = BUILT_IN_FLOWS.warm_sigh;
  const comp = f.then(g);
  const compBack = VesselFlowOp.fromJSON(comp.toJSON());
  const invBack = VesselFlowOp.fromJSON(f.inverse().toJSON());
  assert.equal(auditVesselFlowPrivacy(comp.toJSON()).ok, true);
  assert.ok(vesselDistance(comp.at(0.45), compBack.at(0.45)).total < 1e-6);
  assert.ok(vesselDistance(f.inverse().at(0.45), invBack.at(0.45)).total < 1e-6);
  assert.ok(vesselDistance(f.scale(0.42).at(0.5), f.at(0.5).scale(0.42)).total < 1e-11);
  assert.ok(vesselDistance(f.then(f.inverse()).at(0.5), VesselOp.neutral()).total < 1e-11);

  const flowSpoken = speakGenesis(DEFAULT_SENTENCE, { flow: resolveVesselFlow("whisper_attack:0.6+warm_sigh:0.4") });
  assert.equal(flowSpoken.flowAudit.ok, true);
  assert.equal(flowSpoken.metrics.mimiSolo, 0);
  assert.equal(flowSpoken.metrics.crossBandLink.status, "COHERENT");

  const dyn = createDiscoveryDomain("coupled_oscillator");
  const voc = createDiscoveryDomain("vocal_operators");
  assert.equal(checkDimensionalConsistency("err + vel", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("1.0 * err + vel", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("-2.1 * vel - 1.4 * err", dyn).ok, false);
  assert.equal(checkDimensionalConsistency("1.2 * sway - 0.5 * absSway", dyn).ok, true);
  assert.equal(checkDimensionalConsistency("1.0 * tau + isNucleus", voc).ok, false);
  assert.equal(checkDimensionalConsistency("1.2 * arch - 0.4 * tail", voc).ok, true);

  const eg = new EGraph();
  const ea = eg.add({ kind: "var", name: "a" });
  const eb = eg.add({ kind: "var", name: "b" });
  const fa = eg.add({ kind: "call", fn: "abs", children: [ea] });
  const fb = eg.add({ kind: "call", fn: "abs", children: [eb] });
  eg.union(ea, eb);
  eg.rebuild();
  assert.equal(eg.find(fa), eg.find(fb));
  assert.equal(canonicalizeLawExpr("0 + 1 * x + (y - y) + 1.5 * x").expr, "2.5 * x");
  assert.equal(canonicalizeLawExpr("2 * x + 2 * y").expr, "2 * (x + y)");

  const inv = inventMacroOperators(voc, [
    { expr: "2.0 * (tau / (1 + abs(tau)))" },
    { expr: "3.5 * (arch / (1 + abs(arch)))" },
  ], { minOccurrences: 2 });
  assert.equal(auditOperatorAlgebra(inv).ok, true);
  assert.ok(inv.operators.length >= 1);

  const ax = proveOperatorAxioms({ id: "smooth_sat", fn: (x) => x / (1 + Math.abs(x)), domainMin: -3, domainMax: 3 });
  assert.equal(ax.proofStatus, "proved");
  assert.equal(ax.totality, true);
  assert.equal(ax.parity, "odd");
  assert.equal(ax.dissipativity, "passive");

  const osc = proveOperatorAxioms({ id: "osc", fn: (x) => Math.sin(16 * Math.PI * x), domainMin: -2, domainMax: 2 });
  assert.equal(osc.proofStatus, "proved");
  assert.equal(osc.monotonicity, "non_monotone");
  assert.ok(Math.abs(osc.lipschitzConstant - 16 * Math.PI) < 0.05);

  const bellDec = proveOperatorAxioms({ id: "b_dec", expr: "bell(0, x, 1)", varName: "x", domainMin: 0.5, domainMax: 2 });
  assert.equal(bellDec.proofStatus, "proved");
  assert.equal(bellDec.monotonicity, "non_increasing");
  const bellArch = proveOperatorAxioms({ id: "b_arch", expr: "bell(0, x, 1)", varName: "x", domainMin: -2, domainMax: 2 });
  assert.equal(bellArch.proofStatus, "proved");
  assert.equal(bellArch.monotonicity, "non_monotone");
  const clampLo = proveOperatorAxioms({ id: "c_lo", expr: "clamp(-10, -3 * x, 20)", varName: "x", domainMin: 0, domainMax: 1 });
  assert.equal(clampLo.proofStatus, "proved");
  assert.equal(clampLo.monotonicity, "non_increasing");
  const clampHi = proveOperatorAxioms({ id: "c_hi", expr: "clamp(10, -20, -3 * x)", varName: "x", domainMin: 0, domainMax: 1 });
  assert.equal(clampHi.proofStatus, "proved");
  assert.equal(clampHi.monotonicity, "non_increasing");

  const prog = createGbcProgram({
    id: "gbc_v2_dual_check",
    generator: "thrust",
    insns: [
      packInsn(GBC_OP.SMOOTH_SAT, 25, 0, 0),
      packInsn(GBC_OP.MUL, 26, 16, 25),
      packInsn(GBC_OP.ADD, 27, 26, 17),
      packInsn(GBC_OP.EMA_PREV, 28, 27, 0),
    ],
    consts: [512, 128],
    outReg: 28,
    featureNames: ["err", "vel"],
    guardMode: GBC_GUARD.ABS_GT,
    guardFeat: 0,
    guardThreshQ: 32,
  });
  const dvm = createGbcDualVmState();
  const s1 = execGbcStepDual(prog, [1.0, 0], dvm, 0);
  const s2 = execGbcStepDual(prog, [3.0, 0], dvm, 0);
  assert.ok(Math.abs(s1.val - 0.75) < 1e-9 && Math.abs(s1.dval - 0.25) < 1e-9);
  assert.ok(Math.abs(s2.val - 1.375) < 1e-9 && Math.abs(s2.dval - 0.5) < 1e-9);

  const eps = defaultEpisodesForDomain("coupled_oscillator");
  const odeP = createGbcProgram({
    id: "ode_dual",
    generator: "thrust",
    insns: [packInsn(GBC_OP.MUL, 24, 16, 1)],
    consts: [384, 0],
    outReg: 24,
    featureNames: Object.keys(dyn.features),
  });
  const dg = computeCoupledEpisodeDualGradient([], odeP, eps.train, 0);
  const lp = computeCoupledEpisodeDualGradient([], createGbcProgram({ ...odeP, consts: [385, 0] }), eps.train, 0).loss;
  const lm = computeCoupledEpisodeDualGradient([], createGbcProgram({ ...odeP, consts: [383, 0] }), eps.train, 0).loss;
  assert.ok(Math.abs(dg.grad - (lp - lm) / (2 / 256)) < 1e-4);
});
`;

function copyFileEnsuringDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

/**
 * Pack the self-contained zero-dependency pure-JS Genesis Quickstart into `targetDir`.
 */
export function packStandaloneGenesis(targetDir) {
  const outRoot = path.resolve(targetDir);
  fs.mkdirSync(outRoot, { recursive: true });

  // Clean out stale Crystal / WASM artifacts from prior packs
  fs.rmSync(path.join(outRoot, "concepts/genesis/quickstart/orphan_crystal.mjs"), { force: true });
  fs.rmSync(path.join(outRoot, "concepts/genesis/quickstart/wasm"), { recursive: true, force: true });

  const copied = [];
  for (const rel of STANDALONE_FILES) {
    const src = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required source file for standalone pack: ${rel}`);
    }
    copyFileEnsuringDir(src, path.join(outRoot, rel));
    copied.push(rel);
  }

  // Root convenience copies of presets & offline web studio
  copyFileEnsuringDir(
    path.join(REPO_ROOT, "concepts/genesis/quickstart/presets/orphan.voicelaws.json"),
    path.join(outRoot, "presets/orphan.voicelaws.json"),
  );
  copyFileEnsuringDir(
    path.join(REPO_ROOT, "concepts/genesis/quickstart/presets/orphan.gvox.txt"),
    path.join(outRoot, "presets/orphan.gvox.txt"),
  );
  copyFileEnsuringDir(
    path.join(REPO_ROOT, "concepts/genesis/quickstart/presets/orphan.vessel.json"),
    path.join(outRoot, "presets/orphan.vessel.json"),
  );
  copyFileEnsuringDir(
    path.join(REPO_ROOT, "concepts/genesis/quickstart/presets/default.lawbook.json"),
    path.join(outRoot, "presets/default.lawbook.json"),
  );
  copyFileEnsuringDir(
    path.join(REPO_ROOT, "concepts/genesis/quickstart/presets/hidamari.vessel.json"),
    path.join(outRoot, "presets/hidamari.vessel.json"),
  );
  copyFileEnsuringDir(
    path.join(REPO_ROOT, "concepts/genesis/quickstart/web/index.html"),
    path.join(outRoot, "web/index.html"),
  );

  // Root entrypoints & metadata
  const genesisEntry = path.join(outRoot, "genesis.mjs");
  fs.writeFileSync(genesisEntry, ROOT_GENESIS_MJS, "utf8");
  fs.chmodSync(genesisEntry, 0o755);

  const pyEntry = path.join(outRoot, "quickstart.py");
  fs.writeFileSync(pyEntry, ROOT_QUICKSTART_PY, "utf8");
  fs.chmodSync(pyEntry, 0o755);

  fs.writeFileSync(path.join(outRoot, "package.json"), JSON.stringify(ROOT_PACKAGE_JSON, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(outRoot, ".gitignore"), ROOT_GITIGNORE, "utf8");
  fs.writeFileSync(path.join(outRoot, "README.md"), ROOT_README, "utf8");
  fs.mkdirSync(path.join(outRoot, "test"), { recursive: true });
  fs.writeFileSync(path.join(outRoot, "test/quickstart.test.mjs"), ROOT_TEST_MJS, "utf8");

  return {
    ok: true,
    targetDir: outRoot,
    copiedCount: copied.length,
    files: copied,
  };
}
