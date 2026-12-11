# KoeScript & 声リゾルバ・音レンダラ仕様書 (`koe-script v0.8.0` / `KOE1 v2`)

## 1. `KOE1` バイナリフォーマット (`version = 2` ＆ `version = 1` 後方互換)

- **ヘッダ (`16 Bytes`)**:
  - `magic`: `"KOE1"` (4B ASCII)
  - `version`: `Uint16LE` — **`2`**（`v2`: `airErb` が真の ERB 帯域合計電力）。デコーダ（`parseKoeBytes`）は `version = 1`（旧 FFT ビン密度スケール）も受理し、帯域幅ビン密度オフセット $+10\log_{10}(\Delta f_{\text{band}} / \Delta f_{\text{bin}})$ を自動加算して透過デコードします。
  - `sampleRate`: `Uint32LE`（`4000..192000` Hz、標準 `24000`）
  - `totalSamples`: `Uint32LE`（最大 30 分安全上限、0フレーム時は指定サンプル数の無音出力）
  - `hopSamples`: `Uint16LE`（`1..sampleRate`、24 kHz 時 `240` = 10 ms）
- **フレーム (`52 Bytes / 10 ms = 5.2 KB/s`)**:
  - `f0` (`Uint16LE`, 1/32 Hz 単位, `0` = 無声) + `attackTilt` (`Uint8`) + `shimmer` (`Uint8`) + `voicedErb[28]` (`Uint8[28]`) + `lowPhase[8]` (`Uint8[8]`) + `airErb[12]` (`Uint8[12]`)。

## 2. 声リゾルバ (`v0.8.0`) の調音・音源物理モデル

1. **CV / VC 連続ローカス極・零点軌道**:
   - 各母音の極 $(F_1..F_4)$ を声道スケール `tract` でスケーリングし、先行子音 `onsetCons` と後続子音 `codaCons` の調音点ローカス（両唇・歯茎・硬口蓋・軟口蓋ピンチ・声門）との間を顎（$\tau \approx 13.5\text{ ms}$）・舌（$\tau \approx 22.5\text{ ms}$）の時定数および臨界減衰 2 次系（$\omega = 92\text{ rad/s}$）で連続追跡します。
2. **破裂・摩擦後 10〜30 ms の VOT・声門内転過渡**:
   - 子音解放直後の声門開放率収束（$O_q: 0.80 \to 0.56$）、気管結合によるフォルマント帯域幅の引き締まり、帯気ノイズから有声倍音へのオーバーラップ遷移を連続生成します。
3. **母音定常部の有機的微細動態と Sundberg 高音フォルマント追従**:
   - モーラ内の声門下圧アーチと多周期生理ゆらぎにより定常母音の固定シンセ感を排除し、さらに高音域（$F_0 > 260\text{ Hz}$）では $F_1^* = \text{softMax}(F_1, 1.07 F_0 + 24\text{ Hz})$ により基音の F1 追い抜き（サイン波化）を防ぎます。


## v0.8.0 エアトレーサ合体＆インバース・アコースティクス仕様
- `renderKoeScriptToWav(script, css, { engine: 'air' | 'air-koe1' | 'resolver' })` により `.koes` の全記法を 24セル 1D 音響導波路エアトレーサで直接物理発声可能。
- `inverseAirTraceWavToWav(wavBytes, sr, { targetTractCm, pitchShiftSemi, registerMode })` により外部 `.wav` から 24セル声道断面モーションを逆算して再発声・体型リターゲティング可能。
