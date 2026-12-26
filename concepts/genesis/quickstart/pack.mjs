/**
 * Standalone Repository Packer for Genesis Quickstart.
 * Copies the exact minimal zero-dependency JS/CJS closure (0 B audio, 0 B neural
 * weights, 0 B Python packages) into a target directory matching `poidowl/genesis`.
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
  // AKINA NEON score & DM02 runtime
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
  "concepts/genesis/discovery/cli.mjs",
  "concepts/genesis/discovery/index.mjs",
  // Quickstart unified package
  "concepts/genesis/quickstart/reading.mjs",
  "concepts/genesis/quickstart/engine.mjs",
  "concepts/genesis/quickstart/pack.mjs",
  "concepts/genesis/quickstart/cli.mjs",
  "concepts/genesis/quickstart/index.mjs",
  "concepts/genesis/quickstart/README.md",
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
  version: "2.0.0-operators",
  description:
    "Instant-speak Genesis: zero recordings, zero HuBERT/PyWORLD, pure symbolic Vocal Operator Algebra + VesselOp + LawBook (MIT)",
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

**kawaii・読める・録音ゼロ・そのまま鳴るオープンソース**

ダウンロードして **1 コマンド打つだけ**で、その場で自然な声が鳴ります。
**HuBERT も、PyWORLD も、C++ コンパイラも、外部音声ダウンロードも、\`.venv\` も不要です。**

Run **one command** after cloning and Genesis speaks immediately — **no HuBERT, no PyWORLD, no C++ compiler, no third-party voice downloads, and no \`.venv\`.**

\`\`\`sh
node genesis.mjs say
\`\`\`

（従来の Python コマンド名でも、仮想環境・通信ゼロのまま即座に動きます / The Python wrapper also works instantly with zero venv or network:）

\`\`\`sh
python3 quickstart.py say
\`\`\`

## なぜ配れて、すぐ鳴るのか / Why It Is Distributable & Speaks Immediately

| 層 / Layer | 配布物 / Shipped File | サイズ / Size | 中身 / Contents |
| --- | --- | --- | --- |
| **体（変換）/ Algebra** | \`concepts/genesis/operators/\` | Pure JS | 真空 \`Ω₀\` → 7 ノット VOT・調音結合・\`FS01/132\` / \`AKINA DM02\` |
| **器（個性）/ Vessel** | \`presets/hidamari.vessel.json\` | ~600 B | 30 自由度＋1 ゲージの幾何リー群（録音 0 B） |
| **知（規則）/ LawBook** | \`presets/default.lawbook.json\` | ~2 KB | 零 \`eval\` 記号 AST の韻律・呼吸・調音ルール（参照表 0 B） |
| **耳（反証）/ Ear** | \`src/mimi_audit.mjs\`, \`src/cross_band_link.mjs\` | Pure JS | ニューラル推論ゼロの破綻・チート監査 |

すべて \`auditLawBook\` と \`auditVesselPrivacy\` で自動監査されており、録音波形や音素ビン参照表は 1 バイトも含みません。

## いろいろな使い方 / Commands

\`\`\`sh
# 好きな言葉をかなで発声・声の測地線ブレンド・因果発火トレース表示
node genesis.mjs say "こんにちは、じぇねしすです！" --voice hidamari:0.65+suzume_bright:0.35 --trace

# 内蔵 0 KB 話者プリセット一覧
node genesis.mjs voices

# 8 バイト譜面 AKINA DM02 で描画
node genesis.mjs say --renderer dm02 --out out/genesis-dm02.wav

# 手元のローカル WAV から HuBERT/PyWORLD なしで器と規則を抽出
node genesis.mjs fit /path/to/my-voice.wav --kana "さくらがさく" --name my_voice

# 録音ゼロの耳モードで 0 規則から法則を自己発見
node genesis.mjs discover --mode ear --rounds 4 --out out/discovered.lawbook.json

# 配布ファイルのプライバシー／反オウム監査
node genesis.mjs inspect presets/default.lawbook.json
node genesis.mjs inspect presets/hidamari.vessel.json

# テスト実行
npm test
\`\`\`

オフライン単一 HTML スタジオは \`web/index.html\` をブラウザで開くだけで動きます（CDN 不要・WebAudio 48 kHz）。

## クレジット・ライセンス / Credits & License

- エンジン元 / Upstream: [TTS-LABO](https://github.com/poidowl/TTS-LABO)（MIT, poidowl）
- 録音素材・学習済みニューラルモデルへの依存なし / Zero bundled recordings or neural model weights.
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
  fitLocalVoice,
  listBuiltinVoices,
  speakGenesis,
} from "../concepts/genesis/quickstart/index.mjs";
import { encodeWav } from "../src/wav.mjs";

test("1. Instant zero-setup Genesis speaks cleanly with MIMI SOLO=0 and COHERENT link", () => {
  const res = speakGenesis(DEFAULT_SENTENCE);
  assert.ok(res.wav.length > 48000);
  assert.equal(res.lawBookAudit.ok, true);
  assert.ok(res.lawBookAudit.byteLength < 4096);
  assert.equal(res.vesselAudit.ok, true);
  assert.ok(res.vesselAudit.byteLength < 2048);
  assert.equal(res.metrics.mimiSolo, 0);
  assert.equal(res.metrics.crossBandLink.status, "COHERENT");
  assert.ok(res.trace.some((t) => t.fired.length > 0));
});

test("2. LawBook rules causally drive pitch arch, question rise, and ablation", () => {
  const withLaws = speakGenesis("あきなのこえ、きこえる？", { laws: "default" });
  const emptyLaws = speakGenesis("あきなのこえ、きこえる？", { laws: "empty" });
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_02_question_rise")));
  assert.ok(emptyLaws.trace.every((t) => t.fired.length === 0));
  assert.ok(withLaws.trace.at(-1).dSt > 2.5);
  assert.equal(emptyLaws.trace.at(-1).dSt, 0);
  assert.notDeepEqual(
    withLaws.trace.map((t) => t.hops),
    emptyLaws.trace.map((t) => t.hops),
  );
});

test("3. Vessel geodesic blend and dual FS01/DM02 renderers work offline", () => {
  assert.ok(listBuiltinVoices().length >= 6);
  const blended = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "hidamari:0.6+yorukaze:0.4",
    renderer: "fs01",
  });
  const dm02 = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "akina_mc",
    renderer: "dm02",
  });
  assert.ok(blended.wav.length > 24000);
  assert.ok(dm02.wav.length > 24000);
});

test("4. Local WAV fit extracts privacy-audited VesselOp and LawBook with zero HuBERT/PyWORLD", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-standalone-fit-"));
  try {
    const src = speakGenesis("さくらがさく、かぜがふく。", { voice: "suzume_bright" });
    const wavPath = path.join(tmpDir, "sample.wav");
    fs.writeFileSync(wavPath, encodeWav(src.wav, src.sampleRate));
    const fitted = await fitLocalVoice(wavPath, { kana: "さくらがさく、かぜがふく。", name: "roundtrip", rounds: 2 });
    assert.equal(fitted.vesselAudit.ok, true);
    assert.equal(fitted.lawBookAudit.ok, true);
    const replay = speakGenesis("こんにちは", { vessel: fitted.vessel, lawBook: fitted.lawBook });
    assert.ok(replay.wav.length > 12000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("5. CLI genesis.mjs say --no-play executes cleanly in isolation", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-standalone-cli-"));
  try {
    const outWav = path.join(tmpDir, "out.wav");
    const out = execFileSync(
      process.execPath,
      [path.resolve("genesis.mjs"), "say", "--no-play", "--json", "--out", outWav],
      { encoding: "utf8" },
    );
    const info = JSON.parse(out);
    assert.equal(info.mimiSolo, 0);
    assert.equal(info.crossBandLink.status, "COHERENT");
    assert.ok(fs.statSync(outWav).size > 44000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
`;

function copyFileEnsuringDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

/**
 * Pack the self-contained zero-dependency Genesis Quickstart into `targetDir`.
 */
export function packStandaloneGenesis(targetDir) {
  const outRoot = path.resolve(targetDir);
  fs.mkdirSync(outRoot, { recursive: true });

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
