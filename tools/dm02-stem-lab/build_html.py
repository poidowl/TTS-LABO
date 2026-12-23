"""Build 100% self-contained offline interactive HTML lab for DM02 exact 7-stem separation."""
import base64
import html as html_lib
import json
import os
import sys
from pathlib import Path

if len(sys.argv) != 2 or sys.argv[1] in ("-h", "--help"):
    print(
        "Usage: python3 -B tools/dm02-stem-lab/build_html.py <out_dir>",
        file=sys.stderr,
    )
    sys.exit(0 if len(sys.argv) == 2 else 1)

OUT_DIR = Path(sys.argv[1]).resolve()
OUT_PNG = OUT_DIR / "stem_spectrogram.png"
OUT_HTML = OUT_DIR / "stem_lab.html"

payload = json.loads((OUT_DIR / "stems_payload.json").read_text(encoding="utf-8"))
png_bytes = OUT_PNG.read_bytes()
png_b64 = base64.b64encode(png_bytes).decode("ascii")

embedded_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

bounds = json.loads((OUT_DIR / "plot_bounds.json").read_text(encoding="utf-8"))
left_frac = bounds["leftFrac"]
right_frac = bounds["rightFrac"]
top_frac = bounds["topFrac"]
bot_frac = bounds["botFrac"]
panel_tops = bounds["panelTops"]
panel_h_pct = bounds["panelHeightFrac"] * 100.0

source_label = html_lib.escape(str(payload.get("sourceLabel") or payload["refCommit"]))
unv_engine = str(payload.get("unvEngine", "stft_ola"))
unv_badge_text = "48 kHz TD" if unv_engine == "time_domain" else "100 Hz STFT OLA"
line_text = html_lib.escape(str(payload["line"]))
sample_rate = int(payload["sampleRate"])
sample_rate_khz = f"{sample_rate // 1000}" if sample_rate % 1000 == 0 else f"{sample_rate / 1000:.1f}"
samples = int(payload["samples"])
dur_sec = samples / sample_rate
seed = int(payload["seed"])
export_gain = float(payload["exportGain"])
export_gain_label = f"{export_gain:g}"
double_gain_label = f"{export_gain * 2.0:g}"
one_x_rel = 1.0 / export_gain

time_ticks_html = "".join(f"<span>{(dur_sec * i / 5.0):.2f} s</span>" for i in range(6))

panel5_title = (
    "5. Unvoiced 48 kHz Time-Domain（unv：連続時間領域エンジン）"
    if unv_engine == "time_domain"
    else "5. Unvoiced 100 Hz STFT OLA（unv：/h, s, sh, ts, ch, k, t, br/）"
)
panel_titles = [
    f"1. Full（全7ステム・×{export_gain_label} WAV基準）",
    "2. Voice Core（vt_per + vt_breath + cloud_per）",
    "3. Detached HF Noise Curtain（cloud_noi + air_noi）",
    "4. Voiced Fricative &amp; Releases（vfric_rel：ず・づ＋パフ）",
    panel5_title,
]
overlays = []
for i, ttl in enumerate(panel_titles):
    overlays.append(
        f'<div class="panel-label" style="top:calc({panel_tops[i]*100:.2f}% + 5px)">{ttl}</div>'
    )
marker_tags = []
short_lbl = {"s": "s", "z": "z", "z1": "ず", "ts": "ts", "ch": "ch", "z2": "づ", "aff": "aff", "i": "i"}
dur_ms = dur_sec * 1000.0
for m in payload["markers"]:
    mid_pct = ((m["startMs"] + m["endMs"]) * 0.5 / max(1.0, dur_ms)) * 100.0
    lbl = html_lib.escape(short_lbl.get(m["id"], m["id"]))
    marker_tags.append(
        f'<div class="marker-tag" style="left:{mid_pct:.2f}%;top:calc({panel_tops[0]*100:.2f}% + {panel_h_pct:.2f}% - 22px)">{lbl}</div>'
    )
overlay_html = "\n        ".join(overlays + marker_tags)

html = f"""<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>DM02 7ステム完全分離ラボ ({source_label})</title>
  <style>
    :root {{
      --background: #0b0f17;
      --foreground: #e5edf9;
      --card: #121826;
      --content: #0e1420;
      --border: #283449;
      --card-border: #1e293b;
      --muted-foreground: #94a3b8;
      --code-foreground: #7dd3fc;
      --primary: #38bdf8;
      --primary-foreground: #07131f;
      --success: #34d399;
      --warning: #f59e0b;
      --error: #f87171;
      --link: #7dd3fc;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
    }}
    *, *::before, *::after {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      padding: 12px;
      background: var(--background);
      color: var(--foreground);
      font-family: var(--sans);
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }}
    @media (min-width: 640px) {{ body {{ padding: 20px; }} }}
    .container {{ max-width: 1024px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }}
    .card {{
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 16px;
    }}
    @media (min-width: 640px) {{ .card {{ padding: 16px; }} }}
    .header {{ display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }}
    .header-meta {{ min-width: 0; flex: 1 1 320px; }}
    h1 {{ margin: 0 0 4px 0; font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }}
    @media (min-width: 640px) {{ h1 {{ font-size: 18px; }} }}
    h2 {{ margin: 0; font-size: 12px; font-weight: 600; }}
    .section-kicker {{ color: var(--muted-foreground); text-transform: uppercase; letter-spacing: 0.05em; }}
    .subtitle {{ margin: 0; font-size: 12px; color: var(--muted-foreground); line-height: 1.6; }}
    .mono {{ font-family: var(--mono); }}
    .tabular {{ font-variant-numeric: tabular-nums; }}
    .muted {{ color: var(--muted-foreground); }}
    .code-ref {{ font-family: var(--mono); color: var(--code-foreground); }}
    .badge {{
      font-family: var(--mono);
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 9999px;
      border: 1px solid var(--border);
      background: var(--content);
      color: var(--muted-foreground);
      white-space: nowrap;
    }}
    .badge.ok {{ border-color: var(--success); color: var(--success); }}
    .badge.warn {{ border-color: var(--warning); color: var(--warning); }}
    .badge.err {{ border-color: var(--error); color: var(--error); }}
    .stack-sm {{ display: flex; flex-direction: column; gap: 8px; }}
    .stack-md {{ display: flex; flex-direction: column; gap: 12px; }}
    .row {{ display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }}
    .row-between {{ display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }}
    .row-tight {{ display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }}
    .ml-auto {{ margin-left: auto; }}
    .divider-top {{ padding-top: 8px; border-top: 1px solid var(--card-border); }}
    button, a.btn {{
      font: inherit;
      font-size: 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--content);
      color: var(--foreground);
      padding: 6px 12px;
      cursor: pointer;
      text-decoration: none;
      transition: opacity 0.12s ease;
    }}
    button:hover:not(:disabled), a.btn:hover {{ opacity: 0.88; }}
    button:disabled {{ opacity: 0.4; cursor: default; }}
    .btn-primary {{
      background: var(--primary);
      border-color: var(--primary);
      color: var(--primary-foreground);
      font-weight: 600;
    }}
    .btn-sm {{ padding: 2px 8px; border-radius: 6px; }}
    .btn-gain {{ padding: 4px 10px; border-radius: 6px; }}
    .btn-gain.active {{
      background: var(--primary);
      border-color: var(--primary);
      color: var(--primary-foreground);
      font-weight: 600;
    }}
    .btn-link {{ color: var(--link); white-space: nowrap; }}
    .btn-solo.active {{
      background: var(--warning);
      border-color: var(--warning);
      color: var(--primary-foreground);
      font-weight: 600;
    }}
    .chk-pill {{
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--content);
      cursor: pointer;
      user-select: none;
    }}
    .chk-pill input {{ accent-color: var(--primary); margin: 0; }}
    audio {{ height: 32px; max-width: 260px; }}
    .preset-grid {{
      display: grid;
      grid-template-columns: 1fr;
      gap: 8px;
    }}
    @media (min-width: 640px) {{ .preset-grid {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }} }}
    @media (min-width: 1024px) {{ .preset-grid {{ grid-template-columns: repeat(3, minmax(0, 1fr)); }} }}
    .preset-btn {{
      text-align: left;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--content);
      color: var(--foreground);
    }}
    .preset-btn.active {{
      border-color: var(--primary);
      background: var(--primary);
      color: var(--primary-foreground);
    }}
    .preset-title {{ font-size: 12px; font-weight: 600; }}
    .preset-sub {{ font-size: 12px; color: var(--muted-foreground); margin-top: 2px; }}
    .preset-btn.active .preset-sub {{ color: var(--primary-foreground); opacity: 0.9; }}
    .spec-wrap {{
      position: relative;
      width: 100%;
      overflow: hidden;
      border-radius: 8px;
      border: 1px solid var(--border);
      cursor: crosshair;
      user-select: none;
      background: #0d111a;
    }}
    .spec-img {{ width: 100%; height: auto; display: block; pointer-events: none; }}
    .panel-label {{
      position: absolute;
      left: 6px;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      pointer-events: none;
      background: rgba(9, 13, 20, 0.78);
      color: #e5edf9;
      line-height: 1.2;
    }}
    .marker-tag {{
      position: absolute;
      padding: 1px 4px;
      border-radius: 4px;
      font-family: var(--mono);
      font-size: 12px;
      font-weight: 700;
      pointer-events: none;
      transform: translateX(-50%);
      background: rgba(0, 0, 0, 0.8);
      color: #22d3ee;
      line-height: 1.15;
    }}
    .playhead {{
      position: absolute;
      width: 2px;
      pointer-events: none;
      background: #22d3ee;
      box-shadow: 0 0 6px #22d3ee;
      opacity: 0.9;
    }}
    .time-axis {{
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-family: var(--mono);
      color: var(--muted-foreground);
      padding: 0 2px;
    }}
    .table-wrap {{ overflow-x: auto; }}
    table {{ width: 100%; min-width: 600px; border-collapse: collapse; font-size: 12px; }}
    thead tr {{ text-align: left; color: var(--muted-foreground); border-bottom: 1px solid var(--border); }}
    th {{ padding: 6px 8px 6px 0; font-weight: 600; }}
    th.num, td.num {{ text-align: right; font-family: var(--mono); font-variant-numeric: tabular-nums; white-space: nowrap; }}
    th.desc, td.desc {{ padding-left: 8px; padding-right: 0; }}
    tbody tr {{ border-top: 1px solid var(--card-border); }}
    tbody tr:first-child {{ border-top: 0; }}
    td {{ padding: 8px 8px 8px 0; vertical-align: middle; }}
    .nowrap {{ white-space: nowrap; }}
    .strong {{ font-weight: 600; }}
    .small {{ font-size: 12px; }}
    .footer {{
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: var(--muted-foreground);
      padding: 0 4px;
    }}
  </style>
</head>
<body>
  <div class="container">

    <!-- Header -->
    <header class="card header">
      <div class="header-meta">
        <h1>DM02 7ステム完全分離ラボ</h1>
        <p class="subtitle">
          基準: <code class="code-ref">{source_label}</code> · 無声エンジン: <code class="code-ref">{html_lib.escape(unv_badge_text)}</code> ·「{line_text}」· {sample_rate_khz} kHz · {dur_sec:.2f} s ({samples:,} samples) · seed {seed}
        </p>
      </div>
      <div id="verifyBadge" class="badge">7ステム展開中...</div>
    </header>

    <!-- Transport & Gain Bar -->
    <section class="card stack-md">
      <div class="row">
        <button id="playBtn" disabled class="btn-primary">▶ 再生</button>
        <button id="stopBtn" disabled>■ 停止</button>
        <label class="chk-pill">
          <input id="loopChk" type="checkbox" checked />
          <span>ループ</span>
        </label>
        <div class="row-tight ml-auto small">
          <span class="muted">試聴倍率:</span>
          <button data-gain="{one_x_rel:.8f}" class="gain-btn btn-gain">×1 原音量</button>
          <button data-gain="1" class="gain-btn btn-gain active">×{export_gain_label} 基準</button>
          <button data-gain="2" class="gain-btn btn-gain">×{double_gain_label} 残差拡大</button>
        </div>
      </div>

      <div class="row-between small">
        <div class="row-tight" id="markerBar">
          <span class="muted">区間ジャンプ:</span>
        </div>
        <span id="timeReadout" class="mono tabular muted">0.000 / {dur_sec:.3f} s</span>
      </div>

      <div class="row divider-top">
        <span id="activePresetLabel" class="small strong">原音（全7ステム）</span>
        <div class="row ml-auto">
          <audio id="nativeAudio" controls></audio>
          <a id="downloadWav" download="dm02_separated.wav" class="btn btn-link">WAV保存</a>
        </div>
      </div>
    </section>

    <!-- Presets -->
    <section class="card stack-sm">
      <div class="row-between">
        <h2 class="section-kicker">ワンクリック分離プリセット（再生中に即切替可能）</h2>
        <span id="mixStatsReadout" class="small mono tabular muted"></span>
      </div>
      <div id="presetGrid" class="preset-grid"></div>
    </section>

    <!-- Spectrogram with live playhead & click-to-seek -->
    <section class="card stack-sm">
      <div class="row-between small">
        <h2>5段同期スペクトログラム（0–12 kHz · 24 ms Hann · 2 ms hop · クリックでシーク）</h2>
        <span class="muted">横罫線 = 3 / 6 / 9 kHz · 縦罫線 = 0.25 s 刻み · 水色 = 音素位置</span>
      </div>
      <div id="specWrap" class="spec-wrap">
        <img id="specImg" src="data:image/png;base64,{png_b64}" alt="DM02 5-row separated spectrogram" class="spec-img" />
        {overlay_html}
        <div id="playhead" class="playhead" style="top:{top_frac*100:.2f}%;height:{(bot_frac-top_frac)*100:.2f}%;left:{left_frac*100:.2f}%;"></div>
      </div>
      <div class="time-axis">{time_ticks_html}</div>
    </section>

    <!-- 7-Channel Live Stem Mixer -->
    <section class="card stack-sm">
      <div class="row-between">
        <h2 class="section-kicker">7ch リアルタイム個別ミキサー（ON/OFF・SOLO で自由に足し引き）</h2>
        <button id="clearSoloBtn" class="btn-sm muted">SOLO解除</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>状態</th>
              <th>ステム / 物理成分</th>
              <th class="num">RMS</th>
              <th class="num">&gt;3 kHz</th>
              <th class="num">Peak</th>
              <th class="desc">中身</th>
            </tr>
          </thead>
          <tbody id="mixerBody"></tbody>
        </table>
      </div>
    </section>

    <!-- Exact verification note -->
    <footer class="footer">
      <span id="exactFooter">加算誤差: 計算中...</span>
      <span>Web Audio と WAV は同じ固定倍率。過大な倍率は全組み合わせ共通の上限に調整します。切り替え時は短いフェードがあります。</span>
    </footer>
  </div>

<script>
const PAYLOAD = {embedded_json};
const PLOT_LEFT = {left_frac:.6f};
const PLOT_RIGHT = {right_frac:.6f};
const EXPORT_GAIN = Number(PAYLOAD.exportGain) || 4.0;
const UNV_DESC = PAYLOAD.unvEngine === "time_domain"
  ? "unv（48 kHz 連続時間領域エンジン）"
  : "unv（100 Hz STFT OLA 無声子音）";

const PRESETS = [
  {{ id: "full", name: "原音（全7ステム）", desc: `${{PAYLOAD.sourceLabel || PAYLOAD.refCommit}} 出力と完全一致`, on: ["vt_per","vt_breath","cloud_per","cloud_noi","air_noi","vfric_rel","unv"] }},
  {{ id: "sepA", name: "分離A：ノイズ幕＋有声摩擦パフ", desc: "cloud_noi + air_noi + vfric_rel", on: ["cloud_noi","air_noi","vfric_rel"] }},
  {{ id: "sepB", name: "分離B：非声道ノイズ総分離", desc: "cloud_noi + air_noi + vfric_rel + unv", on: ["cloud_noi","air_noi","vfric_rel","unv"] }},
  {{ id: "sepC", name: "分離C：母音裏ノイズ幕のみ", desc: "cloud_noi + air_noi（5.3–10.9k 白雑音）", on: ["cloud_noi","air_noi"] }},
  {{ id: "sepD", name: "分離D：無声子音のみ", desc: UNV_DESC, on: ["unv"] }},
  {{ id: "sepE", name: "分離E：有声摩擦＆パフ", desc: "vfric_rel（3–5.2k 雑音＋リリース）", on: ["vfric_rel"] }},
  {{ id: "sub1", name: "引算①：原音 − ノイズ幕＆有声摩擦", desc: "声道本体＋周期クラウド＋無声子音", on: ["vt_per","vt_breath","cloud_per","unv"] }},
  {{ id: "sub2", name: "引算②：声道内のみ", desc: "vt_per + vt_breath（室温フロア含む）", on: ["vt_per","vt_breath"] }},
  {{ id: "ref",  name: "基準：純周期声道のみ", desc: "vt_per（= ef66ced 🍎 / 🦍 同位置）", on: ["vt_per"] }},
];

const STEM_ORDER = PAYLOAD.stemOrder;
const SR = PAYLOAD.sampleRate;
const N = PAYLOAD.samples;
const DUR = N / SR;

const enabled = {{}};
const soloed = {{}};
for (const k of STEM_ORDER) {{ enabled[k] = true; soloed[k] = false; }}
let activePresetId = "full";
let listenGain = 1.0;

let audioCtx = null;
let decodedStems = null;
let stemGainNodes = {{}};
let masterGainNode = null;
let maxListenGain = Infinity;
let activeSources = [];
let isPlaying = false;
let playStartCtxTime = 0;
let playOffsetSec = 0;
let rafId = null;
let currentBlobUrl = null;
let activeSegEndSec = null;

function b64ToUint8(b64) {{
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}}

async function gunzipToFloat32(gzB64) {{
  const gzBytes = b64ToUint8(gzB64);
  const ds = new DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  writer.write(gzBytes);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  const dv = new DataView(ab);
  const n = ab.byteLength >> 1;
  const f32 = new Float32Array(n);
  for (let i = 0; i < n; i++) f32[i] = dv.getInt16(i * 2, true) / 32768.0;
  return f32;
}}

function effectiveOn(key) {{
  const anySolo = STEM_ORDER.some((k) => soloed[k]);
  return anySolo ? soloed[key] : enabled[key];
}}

// At each sample the loudest subset is either all positive or all
// negative tracks. One ceiling covers every ON/OFF and SOLO combination,
// including intermediates during the short gain ramps. Never normalize a
// solo, a frame or a single sample independently of the other conditions.
function sharedCeiling(stems) {{
  let bound = 0;
  for (let i = 0; i < N; ++i) {{
    let positive = 0, negative = 0;
    for (const k of STEM_ORDER) {{
      const v = stems[k][i];
      if (v >= 0) positive += v;
      else negative -= v;
    }}
    bound = Math.max(bound, positive, negative);
  }}
  return bound > 0 ? 0.999 / bound : Infinity;
}}

function mixGain() {{
  return Math.fround(Math.min(listenGain, maxListenGain));
}}

function computeMixStats() {{
  if (!decodedStems) return {{ rmsDb: -120, peak: 0 }};
  const activeKeys = STEM_ORDER.filter(effectiveOn);
  if (!activeKeys.length) return {{ rmsDb: -200, peak: 0 }};
  let sq = 0, pk = 0;
  const scale = mixGain();
  for (let i = 0; i < N; i++) {{
    let v = 0;
    for (let j = 0; j < activeKeys.length; j++) v += decodedStems[activeKeys[j]][i];
    const s = v / EXPORT_GAIN;
    sq += s * s;
    const a = Math.abs(v * scale);
    if (a > pk) pk = a;
  }}
  return {{ rmsDb: 10 * Math.log10(sq / Math.max(1, N) + 1e-20), peak: pk }};
}}

function makeWavBlob() {{
  const activeKeys = STEM_ORDER.filter(effectiveOn);
  const scale = mixGain();
  const buf = new ArrayBuffer(44 + N * 2);
  const dv = new DataView(buf);
  const writeStr = (off, s) => {{ for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); }};
  writeStr(0, "RIFF");
  dv.setUint32(4, 36 + N * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, "data");
  dv.setUint32(40, N * 2, true);
  for (let i = 0; i < N; i++) {{
    let v = 0;
    for (let j = 0; j < activeKeys.length; j++) v += decodedStems[activeKeys[j]][i];
    // Embedded tracks were decoded as int16 / 32768. Quantize only once.
    const q = Math.max(-32768, Math.min(32767, Math.round(v * scale * 32768)));
    dv.setInt16(44 + i * 2, q, true);
  }}
  return new Blob([buf], {{ type: "audio/wav" }});
}}

function refreshNativeAudio() {{
  if (!decodedStems) return;
  if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
  const blob = makeWavBlob();
  currentBlobUrl = URL.createObjectURL(blob);
  const el = document.getElementById("nativeAudio");
  el.src = currentBlobUrl;
  const dl = document.getElementById("downloadWav");
  dl.href = currentBlobUrl;
  const mult = (mixGain() * EXPORT_GAIN).toFixed(4).replace(/\\.?0+$/, "");
  dl.download = `dm02_${{activePresetId || "custom"}}_x${{mult}}.wav`;
}}

function applyMixerGains() {{
  if (audioCtx) {{
    const now = audioCtx.currentTime;
    for (const k of STEM_ORDER) {{
      if (stemGainNodes[k]) {{
        stemGainNodes[k].gain.setTargetAtTime(effectiveOn(k) ? 1.0 : 0.0, now, 0.004);
      }}
    }}
    if (masterGainNode) masterGainNode.gain.setTargetAtTime(mixGain(), now, 0.006);
  }}
  updateUi();
  refreshNativeAudio();
}}

function stopSourcesOnly() {{
  for (const src of activeSources) {{
    try {{ src.onended = null; src.stop(); src.disconnect(); }} catch (_) {{}}
  }}
  activeSources = [];
  isPlaying = false;
  if (rafId) {{ cancelAnimationFrame(rafId); rafId = null; }}
}}

function ensureAudioCtx() {{
  if (!audioCtx) {{
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx({{ sampleRate: SR }});
    masterGainNode = audioCtx.createGain();
    masterGainNode.gain.value = mixGain();
    masterGainNode.connect(audioCtx.destination);
    for (const k of STEM_ORDER) {{
      const g = audioCtx.createGain();
      g.gain.value = effectiveOn(k) ? 1.0 : 0.0;
      g.connect(masterGainNode);
      stemGainNodes[k] = g;
    }}
  }}
}}

async function startPlayback(offsetSec = playOffsetSec, segEndSec = null) {{
  if (!decodedStems) return;
  document.getElementById("nativeAudio").pause();
  ensureAudioCtx();
  if (audioCtx.state === "suspended") await audioCtx.resume();
  stopSourcesOnly();
  const loopOn = document.getElementById("loopChk").checked && segEndSec === null;
  const clampedOff = Math.max(0, Math.min(Math.max(0, DUR - 0.01), offsetSec));
  playOffsetSec = clampedOff;
  activeSegEndSec = segEndSec;
  playStartCtxTime = audioCtx.currentTime;
  isPlaying = true;
  for (const k of STEM_ORDER) {{
    const buf = audioCtx.createBuffer(1, N, SR);
    buf.copyToChannel(decodedStems[k], 0);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.loop = loopOn;
    src.connect(stemGainNodes[k]);
    if (segEndSec !== null && segEndSec > clampedOff) {{
      src.start(0, clampedOff, segEndSec - clampedOff);
    }} else {{
      src.start(0, clampedOff);
    }}
    if (k === STEM_ORDER[0]) {{
      src.onended = () => {{
        if (!isPlaying) return;
        if (segEndSec !== null) {{
          playOffsetSec = clampedOff;
          stopSourcesOnly();
          updatePlayheadUI(playOffsetSec);
          updateTransportBtn();
        }} else if (!loopOn) {{
          playOffsetSec = 0;
          stopSourcesOnly();
          updatePlayheadUI(0);
          updateTransportBtn();
        }}
      }};
    }}
    activeSources.push(src);
  }}
  updateTransportBtn();
  tick();
}}

function pausePlayback() {{
  if (isPlaying && audioCtx) {{
    const el = audioCtx.currentTime - playStartCtxTime;
    const loopOn = document.getElementById("loopChk").checked && activeSegEndSec === null;
    playOffsetSec = loopOn ? (playOffsetSec + el) % DUR : Math.min(DUR, playOffsetSec + el);
  }}
  stopSourcesOnly();
  updatePlayheadUI(playOffsetSec);
  updateTransportBtn();
}}

function stopPlayback() {{
  stopSourcesOnly();
  playOffsetSec = 0;
  activeSegEndSec = null;
  updatePlayheadUI(0);
  updateTransportBtn();
}}

function updatePlayheadUI(sec) {{
  const t = Math.max(0, Math.min(DUR, sec));
  const frac = PLOT_LEFT + (t / Math.max(1e-6, DUR)) * (PLOT_RIGHT - PLOT_LEFT);
  document.getElementById("playhead").style.left = `${{(frac * 100).toFixed(3)}}%`;
  document.getElementById("timeReadout").textContent = `${{t.toFixed(3)}} / ${{DUR.toFixed(3)}} s`;
}}

function tick() {{
  if (!isPlaying || !audioCtx) return;
  const el = audioCtx.currentTime - playStartCtxTime;
  const loopOn = document.getElementById("loopChk").checked && activeSegEndSec === null;
  let cur = playOffsetSec + el;
  if (loopOn) cur = cur % DUR;
  else cur = Math.min(DUR, cur);
  updatePlayheadUI(cur);
  rafId = requestAnimationFrame(tick);
}}

function updateTransportBtn() {{
  document.getElementById("playBtn").textContent = isPlaying ? "⏸ 一時停止" : "▶ 再生";
}}

function selectPreset(pid) {{
  const p = PRESETS.find((x) => x.id === pid);
  if (!p) return;
  activePresetId = pid;
  for (const k of STEM_ORDER) {{
    soloed[k] = false;
    enabled[k] = p.on.includes(k);
  }}
  applyMixerGains();
}}

function updateUi() {{
  document.querySelectorAll(".preset-btn").forEach((btn) => {{
    btn.classList.toggle("active", btn.dataset.preset === activePresetId);
  }});

  const presetObj = PRESETS.find((x) => x.id === activePresetId);
  const activeNames = STEM_ORDER.filter(effectiveOn);
  document.getElementById("activePresetLabel").textContent = presetObj
    ? `${{presetObj.name}}`
    : `カスタム（${{activeNames.length ? activeNames.join(" + ") : "無音"}}）`;

  const st = computeMixStats();
  document.getElementById("mixStatsReadout").textContent =
    `選択中RMS: ${{st.rmsDb.toFixed(1)}} dB (原音基準) · 試聴peak: ${{st.peak.toFixed(3)}} · 実倍率 ×${{(mixGain() * EXPORT_GAIN).toFixed(3)}}` +
    (listenGain > maxListenGain ? "（比較用共通上限）" : "");

  document.querySelectorAll(".gain-btn").forEach((btn) => {{
    const g = Number(btn.dataset.gain);
    btn.classList.toggle("active", Math.abs(g - listenGain) < 1e-4);
  }});

  const anySolo = STEM_ORDER.some((k) => soloed[k]);
  STEM_ORDER.forEach((k) => {{
    const row = document.getElementById(`row-${{k}}`);
    if (!row) return;
    const on = effectiveOn(k);
    row.style.opacity = on ? "1" : "0.48";
    const togBtn = document.getElementById(`tog-${{k}}`);
    togBtn.textContent = enabled[k] ? "ON" : "OFF";
    togBtn.className = enabled[k] ? "btn-sm btn-primary" : "btn-sm muted";
    const solBtn = document.getElementById(`sol-${{k}}`);
    solBtn.className = soloed[k] ? "btn-sm btn-solo active" : "btn-sm muted";
    row.title = anySolo && !soloed[k] ? "他チャンネルSOLO中" : "";
  }});
}}

function buildStaticUi() {{
  const grid = document.getElementById("presetGrid");
  PRESETS.forEach((p) => {{
    const btn = document.createElement("button");
    btn.dataset.preset = p.id;
    btn.className = "preset-btn";
    btn.innerHTML = `<div class="preset-title">${{p.name}}</div><div class="preset-sub">${{p.desc}}</div>`;
    btn.addEventListener("click", () => selectPreset(p.id));
    grid.appendChild(btn);
  }});

  const mb = document.getElementById("mixerBody");
  STEM_ORDER.forEach((k) => {{
    const info = PAYLOAD.stems[k];
    const tr = document.createElement("tr");
    tr.id = `row-${{k}}`;
    tr.innerHTML = `
      <td class="nowrap">
        <div class="row-tight">
          <button id="tog-${{k}}" class="btn-sm">ON</button>
          <button id="sol-${{k}}" class="btn-sm">S</button>
        </div>
      </td>
      <td class="nowrap">
        <div class="strong">${{info.ja}}</div>
        <div class="mono muted">${{info.label}}</div>
      </td>
      <td class="num">${{info.rmsDb.toFixed(1)}} dB</td>
      <td class="num">${{info.hp3kDb.toFixed(1)}} dB</td>
      <td class="num">${{info.peak.toFixed(4)}}</td>
      <td class="desc muted">${{info.desc}}</td>
    `;
    mb.appendChild(tr);
    document.getElementById(`tog-${{k}}`).addEventListener("click", () => {{
      enabled[k] = !enabled[k];
      soloed[k] = false;
      activePresetId = null;
      applyMixerGains();
    }});
    document.getElementById(`sol-${{k}}`).addEventListener("click", () => {{
      soloed[k] = !soloed[k];
      activePresetId = null;
      applyMixerGains();
    }});
  }});

  const mBar = document.getElementById("markerBar");
  PAYLOAD.markers.forEach((m) => {{
    const btn = document.createElement("button");
    btn.className = "btn-sm mono";
    btn.textContent = `${{m.label}} (${{m.startMs}}–${{m.endMs}}ms)`;
    btn.addEventListener("click", () => {{
      const s0 = Math.max(0, (m.startMs - 80) / 1000);
      const s1 = Math.min(DUR, (m.endMs + 140) / 1000);
      startPlayback(s0, s1);
    }});
    mBar.appendChild(btn);
  }});

  document.getElementById("playBtn").addEventListener("click", () => {{
    if (isPlaying) pausePlayback();
    else startPlayback(playOffsetSec, null);
  }});
  document.getElementById("stopBtn").addEventListener("click", stopPlayback);
  document.getElementById("clearSoloBtn").addEventListener("click", () => {{
    for (const k of STEM_ORDER) soloed[k] = false;
    activePresetId = null;
    applyMixerGains();
  }});
  document.querySelectorAll(".gain-btn").forEach((btn) => {{
    btn.addEventListener("click", () => {{
      listenGain = Number(btn.dataset.gain);
      applyMixerGains();
    }});
  }});
  document.getElementById("specWrap").addEventListener("click", (ev) => {{
    const rect = ev.currentTarget.getBoundingClientRect();
    const rx = (ev.clientX - rect.left) / Math.max(1, rect.width);
    const norm = Math.max(0, Math.min(1, (rx - PLOT_LEFT) / (PLOT_RIGHT - PLOT_LEFT)));
    const targetSec = norm * DUR;
    playOffsetSec = targetSec;
    updatePlayheadUI(targetSec);
    if (isPlaying) startPlayback(targetSec, null);
  }});
  document.getElementById("nativeAudio").addEventListener("play", () => {{
    if (isPlaying) pausePlayback();
  }});
  updateUi();
}}

async function init() {{
  buildStaticUi();
  const badge = document.getElementById("verifyBadge");
  try {{
    const map = {{}};
    for (const k of STEM_ORDER) {{
      map[k] = await gunzipToFloat32(PAYLOAD.stems[k].gzB64);
    }}
    decodedStems = map;
    maxListenGain = sharedCeiling(map);
    let pk = 0;
    for (let i = 0; i < N; i++) {{
      let s = 0;
      for (let j = 0; j < STEM_ORDER.length; j++) s += map[STEM_ORDER[j]][i];
      const a = Math.abs(s);
      if (a > pk) pk = a;
    }}
    const ac = PAYLOAD.additiveCheck;
    if (ac.softClipActive) {{
      badge.textContent = `⚠ softClip active · max|Σ−full|=${{ac.maxAddErr.toExponential(2)}}`;
      badge.className = "badge warn";
    }} else {{
      badge.textContent = `✓ 完全分離 verified · max|Σ−full|=${{ac.maxAddErr.toExponential(2)}}`;
      badge.className = "badge ok";
    }}
    document.getElementById("exactFooter").textContent =
      `抽出時加算誤差: max=${{ac.maxAddErr.toExponential(2)}} / RMS=${{ac.rmsAddErr.toExponential(2)}} · 展開後×${{EXPORT_GAIN}}ピーク=${{pk.toFixed(4)}} · full.wav SHA256=${{PAYLOAD.fullSha256.slice(0,12)}}…`;
    document.getElementById("playBtn").disabled = false;
    document.getElementById("stopBtn").disabled = false;
    applyMixerGains();
  }} catch (err) {{
    badge.textContent = `展開エラー: ${{err.message}}`;
    badge.className = "badge err";
    console.error(err);
  }}
}}
init();
</script>
</body>
</html>
"""

OUT_HTML.write_text(html, encoding="utf-8")
sz = os.path.getsize(OUT_HTML)
print(f"Wrote {OUT_HTML} ({sz:,} B = {sz/1e6:.3f} MB)")
