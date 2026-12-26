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
  // Vocal Operator Algebra & VesselOp Lie group
  "concepts/genesis/operators/algebra.mjs",
  "concepts/genesis/operators/utterance.mjs",
  "concepts/genesis/operators/projections.mjs",
  "concepts/genesis/operators/inverse.mjs",
  "concepts/genesis/operators/vessel.mjs",
  "concepts/genesis/operators/cli.mjs",
  "concepts/genesis/operators/index.mjs",
  // Generalized Law-Discovery & Anti-Goodhart Engine
  "concepts/genesis/discovery/expr.mjs",
  "concepts/genesis/discovery/core.mjs",
  "concepts/genesis/discovery/proposers.mjs",
  "concepts/genesis/discovery/vocal_domain.mjs",
  "concepts/genesis/discovery/dynamics_domain.mjs",
  "concepts/genesis/discovery/cli.mjs",
  "concepts/genesis/discovery/index.mjs",
  // Quickstart unified package (Full-Discharge 524s pure-JS FS01 + Sparkless, default voice: orphan)
  "concepts/genesis/quickstart/phonology.mjs",
  "concepts/genesis/quickstart/fs01_vocalizer.mjs",
  "concepts/genesis/quickstart/voicelaws_fit.mjs",
  "concepts/genesis/quickstart/reading.mjs",
  "concepts/genesis/quickstart/engine.mjs",
  "concepts/genesis/quickstart/pack.mjs",
  "concepts/genesis/quickstart/cli.mjs",
  "concepts/genesis/quickstart/index.mjs",
  "concepts/genesis/quickstart/README.md",
  "concepts/genesis/quickstart/presets/orphan.voicelaws.json",
  "concepts/genesis/quickstart/presets/orphan.vessel.json",
  "concepts/genesis/quickstart/presets/default.lawbook.json",
  "concepts/genesis/quickstart/presets/hidamari.vessel.json",
  "concepts/genesis/quickstart/web/index.html",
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
  version: "2.6.0-operators",
  description:
    "Instant-speak Genesis: Stem-separated 524s synthetic U/A/P laws + pure-JS FS01 + Sparkless v2 + Multi-Domain Anti-Goodhart Law Discovery (0 WASM, 0 human recordings, default voice orphan, MIT)",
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

**読める・人間録音ゼロ・WASM ゼロ・524 秒倍音/息分離蒸留 × 純 JS \`FS01 + Sparkless v2\` × 多ドメイン法則発見**

ダウンロードして **1 コマンド打つだけ**で、純合成 96 文（**524.25 秒・人間録音 0 秒**）の倍音/息 2 系統分離から蒸留した本物の \`{ U, A, P }\` 規則表が、純 JS の **\`FS01 (132 B/10ms) + Sparkless v2\`**（既定ボイス **\`orphan\`**・48 kHz）で即座に鳴ります。
**必要なのは Node.js 20 以上だけ（\`npm install\` すら不要）。** WASM も、HuBERT も、PyWORLD も、C++ コンパイラも、外部音声ダウンロードも、\`.venv\` も一切いりません。

**Requires only Node.js 20+ (zero \`npm install\`).** Run one command after cloning and Genesis speaks immediately through pure-JS **\`FS01 + Sparkless v2\`** backed by **524.25 s (96 sentences, 0 s human recordings)** of stem-separated \`{ U, A, P }\` laws (**\`orphan\`**, 48 kHz), plus domain-independent Anti-Goodhart symbolic law discovery.

\`\`\`sh
git clone https://github.com/poidowl/genesis && cd genesis && node genesis.mjs say
\`\`\`

（従来の Python コマンド名でも、仮想環境・通信ゼロのまま即座に動きます / The Python wrapper also works instantly with zero venv or network:）

\`\`\`sh
python3 quickstart.py say
\`\`\`

## なぜ配れて、しかも \`Sparkless\` が本気で鳴り、声以外でも法則を発見できるのか

| 層 / Layer | 配布物 / Shipped File | サイズ / Size | 中身 / Contents |
| --- | --- | --- | --- |
| **音素則（2系統分離蒸留）** | \`presets/orphan.voicelaws.json\` | ~385 KB (gzip ~72 KB) | 96 文・**524.25 秒の純合成音声**を倍音/息 2 系統分離で蒸留した 40 音素 × 7 位相 × 129 ビン \`{ U, A, P }\` 規則表（人間録音 **0 秒**） |
| **声（描画）/ Engine** | \`concepts/genesis/quickstart/fs01_vocalizer.mjs\` + \`phonology.mjs\` + \`on_air/sparkless.cjs\` | Pure JS | **唯一の発声経路 \`FS01 (132 B/10ms) + Sparkless v2\`**（声勢ヒステリシス・内転ウエスト調整・非対称声門閉鎖位相・生きた休止フロア・36帯域シルク息・連続無声化ガード＆アスピレーション橋渡し・\`MIMI SOLO = 0\`・WASM 0 B） |
| **器（個性）/ Vessel** | \`presets/orphan.vessel.json\` ほか内蔵 7 器 | ~670 B | 30 自由度＋1 ゲージの幾何リー群（相対モーフィング対応・人間録音 0 B） |
| **知（多ドメイン法則発見）** | \`concepts/genesis/discovery/\` + \`presets/default.lawbook.json\` | Pure JS / ~2.5 KB | 零 \`eval\` 記号 AST・交互作用/連言条件合成・因果アブレーション枝刈り・\`vocal_operators\` / \`coupled_oscillator\` 2 ドメイン対応 |
| **耳（反証）/ Ear** | \`src/mimi_audit.mjs\`, \`src/cross_band_link.mjs\` | Pure JS | ニューラル推論ゼロの破綻・チート監査 |

## いろいろな使い方 / Commands

\`\`\`sh
# 好きな言葉をかな（または定番漢字）・アクセント核マーカー（' / ’ / ꜜ）付きで発声・ブレンド・因果トレース
node genesis.mjs say "あ'めがふって、き'くのはながさきました。" --voice orphan:0.6+yorukaze:0.4 --trace

# 内蔵 0 KB 話者プリセット一覧
node genesis.mjs voices

# 登録済み法則発見ドメイン一覧（vocal_operators / coupled_oscillator）
node genesis.mjs domains

# 手元のローカル WAV（1 本でも複数本・ディレクトリでも可）から HuBERT/PyWORLD なしで { U, A, P } 規則表・器・韻律法則を抽出
node genesis.mjs fit /path/to/my-voice.wav --kana "さくらがさく" --name my_voice

# 追加 WAV を食わせて既存の器と { U, A, P } 規則表をベイズ段階更新（生波形 0 B）
node genesis.mjs fit /path/to/more-wavs/ --base out/custom.vessel.json --name my_voice

# 適応済みボイスで発声（--voicelaws 指定時は anchorVessel を自動適用）
node genesis.mjs say "あたらしいこえお、きいてね。" --voicelaws out/custom.voicelaws.json --laws out/custom.lawbook.json

# 録音ゼロの耳モード（または FS01+Sparkless 直結の quickstart モード）で法則を自己発見
node genesis.mjs discover --mode ear --rounds 4 --out out/discovered.lawbook.json
node genesis.mjs discover --domain vocal_operators --mode quickstart --rounds 4 --out out/qs.lawbook.json

# 非音声ドメイン（2自由度・台車＋振り子制御）で法則をゼロテンプレートから自己発見・実行
node genesis.mjs discover --domain coupled_oscillator --rounds 5 --out out/dynamics.lawbook.json
node genesis.mjs run out/dynamics.lawbook.json

# 配布ファイル・適応済みファイルの監査（人間録音 0 秒 / 生波形 0 B を確認）
node genesis.mjs inspect presets/orphan.voicelaws.json
node genesis.mjs inspect presets/orphan.vessel.json
node genesis.mjs inspect presets/default.lawbook.json

# テスト実行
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
  DEFAULT_SENTENCE,
  alignTranscriptHsmm,
  discoverQuickstartLaws,
  executeLawBookProgram,
  fitLocalVoice,
  listBuiltinVoices,
  listDiscoveryDomains,
  loadDefaultVessel,
  loadDefaultVoiceLaws,
  observePcm10ms,
  resolveQuickstartVessel,
  speakGenesis,
  transportVoiceLawsByVessel,
} from "../concepts/genesis/quickstart/index.mjs";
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

    const replay = speakGenesis("こんにちは", { voiceLaws: refined.voiceLaws, lawBook: fitted.lawBook });
    assert.equal(replay.renderer, "fs01");
    assert.ok(replay.wav.length > 12000);
    assert.equal(replay.metrics.mimiSolo, 0);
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
