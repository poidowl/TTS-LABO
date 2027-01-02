# Ear-SINDy 生存規則

計測日: 2027-01-02
ライブラリ: 10028 候補
生存: 163 本
モデル本体（シリアライズ JSON）: 112536 B。0 B ではない。
学習: 合成 9 話者 × 48 文。封印 held-out と JSUT は学習に使っていない。

安定度は 12 回の utterance bootstrap で、その規則が再び非零になった割合。

生存規則のうち安定度 ≥ 0.5: 159 / 163
安定度 ≥ 0.8: 129 / 163
安定度 = 1.0: 85 / 163

## 全体ランキング（|重み| 上位 40）

| 順位 | |w| | 主音素 | 安定度 | 規則 |
| ---: | ---: | :--- | ---: | :--- |
| 1 | 0.1199 | `sil` | 1 | 相対レベルが20 ms後の50 ms窓で平均レベル |
| 2 | 0.1153 | `sil` | 1 | 相対レベルが20 ms後の30 ms窓で平均レベル |
| 3 | 0.1147 | `sil` | 1 | 相対レベルが20 ms後の80 ms窓で平均レベル |
| 4 | 0.1089 | `sil` | 1 | 相対レベルが現フレームの10 ms窓で平均レベル |
| 5 | 0.1026 | `o` | 1 | ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 6 | 0.1006 | `sil` | 1 | 相対レベルが現フレームの30 ms窓で平均レベル |
| 7 | 0.0909 | `sil` | 1 | 相対レベルが現フレームの50 ms窓で平均レベル |
| 8 | 0.0907 | `sil` | 1 | 相対レベルが20 ms後の160 ms窓で平均レベル |
| 9 | 0.0891 | `o` | 1 | ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の30 ms窓で平均レベル |
| 10 | 0.0799 | `sil` | 1 | 相対レベルが現フレームの80 ms窓で平均レベル |
| 11 | 0.0713 | `o` | 1 | ERB10(1098 Hz)対ERB11(1277 Hz)の比が現フレームの10 ms窓で平均レベル |
| 12 | 0.0681 | `o` | 1 | ERB9(940 Hz)対ERB12(1481 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 13 | 0.0670 | `o` | 1 | ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の80 ms窓で平均レベル |
| 14 | 0.0664 | `o` | 1 | ERB12(1481 Hz)対ERB9(940 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 15 | 0.0652 | `a` | 1 | ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 16 | 0.0634 | `a` | 1 | ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 17 | 0.0632 | `o` | 1 | ERB10(1098 Hz)対ERB11(1277 Hz)の比が現フレームの30 ms窓で平均レベル |
| 18 | 0.0624 | `sil` | 1 | 相対レベルが10 ms前の10 ms窓で平均レベル |
| 19 | 0.0604 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが40 ms後の100 ms窓で平均レベル |
| 20 | 0.0600 | `o` | 1 | ERB9(940 Hz)対ERB12(1481 Hz)の比が20 ms後の30 ms窓で平均レベル |
| 21 | 0.0600 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが40 ms後の80 ms窓で平均レベル |
| 22 | 0.0569 | `o` | 1 | ERB9(940 Hz)対ERB12(1481 Hz)の比が現フレームの10 ms窓で平均レベル |
| 23 | 0.0561 | `o` | 1 | ERB12(1481 Hz)対ERB9(940 Hz)の比が20 ms後の30 ms窓で平均レベル |
| 24 | 0.0499 | `a` | 1 | ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの30 ms窓で平均レベル |
| 25 | 0.0480 | `sil` | 1 | 相対レベルが10 ms前の30 ms窓で平均レベル |
| 26 | 0.0479 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが20 ms後の80 ms窓で平均レベル |
| 27 | 0.0476 | `sil` | 1 | 相対レベルが20 ms後の10 ms窓で平均レベル |
| 28 | 0.0473 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが10 ms後の50 ms窓で平均レベル |
| 29 | 0.0462 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが20 ms後の50 ms窓で平均レベル |
| 30 | 0.0460 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが20 ms後の40 ms窓で平均レベル |
| 31 | 0.0428 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが10 ms後の40 ms窓で平均レベル |
| 32 | 0.0411 | `i` | 1 | ERB12(1481 Hz)対ERB16(2610 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 33 | 0.0411 | `a` | 1 | ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の80 ms窓で平均レベル |
| 34 | 0.0410 | `a` | 1 | ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの10 ms窓で平均レベル |
| 35 | 0.0408 | `sil` | 1 | 相対レベルが現フレームの160 ms窓で平均レベル |
| 36 | 0.0407 | `a` | 1 | ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの30 ms窓で平均レベル |
| 37 | 0.0397 | `i` | 1 | ERB10(1098 Hz)帯のエネルギーが10 ms後の30 ms窓で平均レベル |
| 38 | 0.0388 | `o` | 1 | ERB9(940 Hz)対ERB12(1481 Hz)の比が現フレームの30 ms窓で平均レベル |
| 39 | 0.0381 | `o` | 1 | ERB12(1481 Hz)対ERB8(801 Hz)の比が20 ms後の50 ms窓で平均レベル |
| 40 | 0.0379 | `o` | 1 | ERB10(1098 Hz)対ERB11(1277 Hz)の比が10 ms前の10 ms窓で平均レベル |

## 音素別

### /sil/（19 本）

- |w|=0.1199 安定度 1: 相対レベルが20 ms後の50 ms窓で平均レベル / relative level mean level over 50 ms at 20 ms later
- |w|=0.1153 安定度 1: 相対レベルが20 ms後の30 ms窓で平均レベル / relative level mean level over 30 ms at 20 ms later
- |w|=0.1147 安定度 1: 相対レベルが20 ms後の80 ms窓で平均レベル / relative level mean level over 80 ms at 20 ms later
- |w|=0.1089 安定度 1: 相対レベルが現フレームの10 ms窓で平均レベル / relative level mean level over 10 ms at current frame
- |w|=0.1006 安定度 1: 相対レベルが現フレームの30 ms窓で平均レベル / relative level mean level over 30 ms at current frame
- |w|=0.0909 安定度 1: 相対レベルが現フレームの50 ms窓で平均レベル / relative level mean level over 50 ms at current frame
- |w|=0.0907 安定度 1: 相対レベルが20 ms後の160 ms窓で平均レベル / relative level mean level over 160 ms at 20 ms later
- |w|=0.0799 安定度 1: 相対レベルが現フレームの80 ms窓で平均レベル / relative level mean level over 80 ms at current frame
- |w|=0.0624 安定度 1: 相対レベルが10 ms前の10 ms窓で平均レベル / relative level mean level over 10 ms at 10 ms earlier
- |w|=0.0480 安定度 1: 相対レベルが10 ms前の30 ms窓で平均レベル / relative level mean level over 30 ms at 10 ms earlier
- |w|=0.0476 安定度 1: 相対レベルが20 ms後の10 ms窓で平均レベル / relative level mean level over 10 ms at 20 ms later
- |w|=0.0408 安定度 1: 相対レベルが現フレームの160 ms窓で平均レベル / relative level mean level over 160 ms at current frame
- |w|=0.0318 安定度 0.917: 正規化F0が20 ms後の160 ms窓で平均レベル / normalized F0 mean level over 160 ms at 20 ms later
- |w|=0.0312 安定度 1: 相対レベルが10 ms前の50 ms窓で平均レベル / relative level mean level over 50 ms at 10 ms earlier
- |w|=0.0246 安定度 1: 相対レベルが10 ms前の80 ms窓で平均レベル / relative level mean level over 80 ms at 10 ms earlier
- |w|=0.0187 安定度 0.917: 正規化F0が20 ms後の80 ms窓で平均レベル / normalized F0 mean level over 80 ms at 20 ms later
- |w|=0.0179 安定度 0.833: 正規化F0が20 ms後の50 ms窓で平均レベル / normalized F0 mean level over 50 ms at 20 ms later
- |w|=0.0137 安定度 0.75: 正規化F0が20 ms後の30 ms窓で平均レベル / normalized F0 mean level over 30 ms at 20 ms later
- |w|=0.0010 安定度 0.583: 正規化F0が現フレームの160 ms窓で平均レベル / normalized F0 mean level over 160 ms at current frame

### /a/（51 本）

- |w|=0.0652 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0634 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0499 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean over 30 ms at current frame
- |w|=0.0411 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 80 ms at 20 ms later
- |w|=0.0410 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの10 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 10 ms at current frame
- |w|=0.0407 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 30 ms at current frame
- |w|=0.0345 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0338 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0322 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0317 安定度 1: ERB12(1481 Hz)対ERB14(1974 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 14 (1974 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0309 安定度 1: ERB12(1481 Hz)対ERB14(1974 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 14 (1974 Hz) ratio mean over 30 ms at current frame
- |w|=0.0307 安定度 1: ERB8(801 Hz)帯のエネルギーが20 ms後の50 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 50 ms at 20 ms later
- |w|=0.0306 安定度 0.833: ERB8(801 Hz)帯のエネルギーが現フレームの10 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 10 ms at current frame
- |w|=0.0305 安定度 1: ERB8(801 Hz)帯のエネルギーが10 ms後の30 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 30 ms at 10 ms later
- |w|=0.0295 安定度 0.5: ERB6(570 Hz)対ERB7(678 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 6 (570 Hz) vs ERB 7 (678 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0280 安定度 1: ERB11(1277 Hz)対ERB14(1974 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 11 (1277 Hz) vs ERB 14 (1974 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0279 安定度 0.833: ERB8(801 Hz)帯のエネルギーが10 ms後の40 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 40 ms at 10 ms later
- |w|=0.0250 安定度 1: ERB8(801 Hz)帯のエネルギーが20 ms後の40 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 40 ms at 20 ms later
- |w|=0.0230 安定度 1: ERB11(1277 Hz)対ERB14(1974 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 11 (1277 Hz) vs ERB 14 (1974 Hz) ratio mean level over 30 ms at current frame
- |w|=0.0224 安定度 0.833: ERB8(801 Hz)帯のエネルギーが現フレームの20 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 20 ms at current frame
- |w|=0.0223 安定度 1: ERB11(1277 Hz)対ERB14(1974 Hz)の比が現フレームの10 ms窓で平均レベル / ERB 11 (1277 Hz) vs ERB 14 (1974 Hz) ratio mean level over 10 ms at current frame
- |w|=0.0206 安定度 0.917: ERB8(801 Hz)帯のエネルギーが10 ms後の20 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 20 ms at 10 ms later
- |w|=0.0195 安定度 0.917: ERB8(801 Hz)帯のエネルギーが40 ms後の80 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 80 ms at 40 ms later
- |w|=0.0190 安定度 1: ERB12(1481 Hz)対ERB13(1712 Hz)の比が10 ms前の10 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 10 ms at 10 ms earlier
- |w|=0.0183 安定度 0.833: ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 50 ms at current frame
- |w|=0.0178 安定度 0.917: ERB7(678 Hz)帯のエネルギーが10 ms後の30 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 30 ms at 10 ms later
- |w|=0.0167 安定度 0.833: ERB12(1481 Hz)対ERB13(1712 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean over 50 ms at current frame
- |w|=0.0165 安定度 0.917: ERB12(1481 Hz)対ERB14(1974 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 14 (1974 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0159 安定度 0.583: ERB8(801 Hz)帯のエネルギーが10 ms後の50 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 50 ms at 10 ms later
- |w|=0.0141 安定度 0.583: ERB8(801 Hz)帯のエネルギーが現フレームの30 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 30 ms at current frame
- |w|=0.0138 安定度 0.5: ERB6(570 Hz)対ERB7(678 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 6 (570 Hz) vs ERB 7 (678 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0125 安定度 0.667: ERB5(475 Hz)対ERB6(570 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 5 (475 Hz) vs ERB 6 (570 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0106 安定度 0.833: ERB8(801 Hz)帯のエネルギーが20 ms後の30 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 30 ms at 20 ms later
- |w|=0.0106 安定度 0.833: ERB7(678 Hz)帯のエネルギーが現フレームの20 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 20 ms at current frame
- |w|=0.0105 安定度 0.25: ERB6(570 Hz)対ERB7(678 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 6 (570 Hz) vs ERB 7 (678 Hz) ratio mean level over 80 ms at 20 ms later
- |w|=0.0099 安定度 0.833: ERB7(678 Hz)帯のエネルギーが10 ms後の40 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 40 ms at 10 ms later
- |w|=0.0095 安定度 0.833: ERB7(678 Hz)帯のエネルギーが現フレームの10 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 10 ms at current frame
- |w|=0.0093 安定度 0.917: ERB12(1481 Hz)対ERB14(1974 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 14 (1974 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0081 安定度 0.583: ERB8(801 Hz)帯のエネルギーが40 ms後の100 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 100 ms at 40 ms later
- |w|=0.0078 安定度 0.833: ERB11(1277 Hz)対ERB14(1974 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 11 (1277 Hz) vs ERB 14 (1974 Hz) ratio mean level over 80 ms at 20 ms later
- |w|=0.0076 安定度 0.917: ERB7(678 Hz)帯のエネルギーが10 ms後の20 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 20 ms at 10 ms later
- |w|=0.0074 安定度 0.667: ERB4(391 Hz)対ERB7(678 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 4 (391 Hz) vs ERB 7 (678 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0061 安定度 0.75: ERB7(678 Hz)帯のエネルギーが20 ms後の40 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 40 ms at 20 ms later
- |w|=0.0059 安定度 0.667: ERB4(391 Hz)対ERB7(678 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 4 (391 Hz) vs ERB 7 (678 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0052 安定度 0.917: ERB11(1277 Hz)対ERB14(1974 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 11 (1277 Hz) vs ERB 14 (1974 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0051 安定度 0.75: ERB11(1277 Hz)対ERB14(1974 Hz)の比が10 ms前の10 ms窓で平均レベル / ERB 11 (1277 Hz) vs ERB 14 (1974 Hz) ratio mean level over 10 ms at 10 ms earlier
- |w|=0.0033 安定度 0.833: ERB7(678 Hz)帯のエネルギーが20 ms後の50 ms窓で平均レベル / ERB 7 (678 Hz) energy mean level over 50 ms at 20 ms later
- |w|=0.0033 安定度 0.5: ERB8(801 Hz)帯のエネルギーが10 ms前の10 ms窓で平均レベル / ERB 8 (801 Hz) energy mean level over 10 ms at 10 ms earlier
- |w|=0.0021 安定度 0.417: ERB12(1481 Hz)対ERB13(1712 Hz)の比が10 ms前の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 13 (1712 Hz) ratio mean level over 30 ms at 10 ms earlier
- |w|=0.0021 安定度 0: ERB6(570 Hz)対ERB7(678 Hz)の比が現フレームの10 ms窓で平均レベル / ERB 6 (570 Hz) vs ERB 7 (678 Hz) ratio mean level over 10 ms at current frame
- |w|=0.0004 安定度 0.583: ERB12(1481 Hz)対ERB14(1974 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 14 (1974 Hz) ratio mean over 50 ms at current frame

### /i/（57 本）

- |w|=0.0604 安定度 1: ERB10(1098 Hz)帯のエネルギーが40 ms後の100 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 100 ms at 40 ms later
- |w|=0.0600 安定度 1: ERB10(1098 Hz)帯のエネルギーが40 ms後の80 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 80 ms at 40 ms later
- |w|=0.0479 安定度 1: ERB10(1098 Hz)帯のエネルギーが20 ms後の80 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 80 ms at 20 ms later
- |w|=0.0473 安定度 1: ERB10(1098 Hz)帯のエネルギーが10 ms後の50 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 50 ms at 10 ms later
- |w|=0.0462 安定度 1: ERB10(1098 Hz)帯のエネルギーが20 ms後の50 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 50 ms at 20 ms later
- |w|=0.0460 安定度 1: ERB10(1098 Hz)帯のエネルギーが20 ms後の40 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 40 ms at 20 ms later
- |w|=0.0428 安定度 1: ERB10(1098 Hz)帯のエネルギーが10 ms後の40 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 40 ms at 10 ms later
- |w|=0.0411 安定度 1: ERB12(1481 Hz)対ERB16(2610 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 16 (2610 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0397 安定度 1: ERB10(1098 Hz)帯のエネルギーが10 ms後の30 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 30 ms at 10 ms later
- |w|=0.0365 安定度 1: ERB10(1098 Hz)帯のエネルギーが20 ms後の30 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 30 ms at 20 ms later
- |w|=0.0339 安定度 1: ERB10(1098 Hz)帯のエネルギーが10 ms後の20 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 20 ms at 10 ms later
- |w|=0.0338 安定度 1: ERB10(1098 Hz)帯のエネルギーが20 ms後の100 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 100 ms at 20 ms later
- |w|=0.0323 安定度 0.917: ERB16(2610 Hz)対ERB12(1481 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 12 (1481 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0317 安定度 1: ERB16(2610 Hz)対ERB12(1481 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 12 (1481 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0317 安定度 0.833: ERB16(2610 Hz)対ERB13(1712 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 13 (1712 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0311 安定度 0.75: ERB13(1712 Hz)対ERB16(2610 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 13 (1712 Hz) vs ERB 16 (2610 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0286 安定度 1: ERB10(1098 Hz)帯のエネルギーが10 ms後の80 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 80 ms at 10 ms later
- |w|=0.0284 安定度 0.833: ERB12(1481 Hz)対ERB16(2610 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 16 (2610 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0273 安定度 0.75: ERB13(1712 Hz)対ERB16(2610 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 13 (1712 Hz) vs ERB 16 (2610 Hz) ratio mean level over 80 ms at 20 ms later
- |w|=0.0270 安定度 1: ERB10(1098 Hz)帯のエネルギーが現フレームの20 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 20 ms at current frame
- |w|=0.0250 安定度 0.917: ERB10(1098 Hz)帯のエネルギーが40 ms後の50 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 50 ms at 40 ms later
- |w|=0.0249 安定度 1: ERB11(1277 Hz)帯のエネルギーが40 ms後の100 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 100 ms at 40 ms later
- |w|=0.0246 安定度 1: ERB10(1098 Hz)帯のエネルギーが現フレームの30 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 30 ms at current frame
- |w|=0.0246 安定度 1: ERB10(1098 Hz)帯のエネルギーが現フレームの10 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 10 ms at current frame
- |w|=0.0239 安定度 0.75: ERB16(2610 Hz)対ERB13(1712 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 13 (1712 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0235 安定度 0.917: ERB16(2610 Hz)対ERB11(1277 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 11 (1277 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0232 安定度 1: ERB11(1277 Hz)帯のエネルギーが40 ms後の80 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 80 ms at 40 ms later
- |w|=0.0214 安定度 1: ERB10(1098 Hz)帯のエネルギーが現フレームの40 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 40 ms at current frame
- |w|=0.0213 安定度 0.833: ERB10(1098 Hz)帯のエネルギーが40 ms後の160 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 160 ms at 40 ms later
- |w|=0.0193 安定度 0.917: ERB10(1098 Hz)帯のエネルギーが現フレームの50 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 50 ms at current frame
- |w|=0.0190 安定度 1: ERB11(1277 Hz)帯のエネルギーが20 ms後の50 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 50 ms at 20 ms later
- |w|=0.0184 安定度 0.833: ERB16(2610 Hz)対ERB11(1277 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 11 (1277 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0181 安定度 0.833: ERB16(2610 Hz)対ERB12(1481 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 12 (1481 Hz) ratio mean over 30 ms at current frame
- |w|=0.0158 安定度 0.833: ERB12(1481 Hz)対ERB16(2610 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 16 (2610 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0145 安定度 0.833: ERB16(2610 Hz)対ERB12(1481 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 12 (1481 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0137 安定度 1: ERB11(1277 Hz)帯のエネルギーが20 ms後の40 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 40 ms at 20 ms later
- |w|=0.0125 安定度 1: ERB11(1277 Hz)帯のエネルギーが20 ms後の80 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 80 ms at 20 ms later
- |w|=0.0122 安定度 1: ERB11(1277 Hz)帯のエネルギーが10 ms後の50 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 50 ms at 10 ms later
- |w|=0.0121 安定度 0.833: ERB12(1481 Hz)対ERB17(2994 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 17 (2994 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0120 安定度 0.833: ERB12(1481 Hz)対ERB16(2610 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 16 (2610 Hz) ratio mean over 30 ms at current frame
- |w|=0.0118 安定度 0.75: ERB12(1481 Hz)対ERB17(2994 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 17 (2994 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0109 安定度 0.667: ERB10(1098 Hz)帯のエネルギーが20 ms後の20 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 20 ms at 20 ms later
- |w|=0.0104 安定度 0.667: ERB16(2610 Hz)対ERB13(1712 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 13 (1712 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0101 安定度 0.667: ERB13(1712 Hz)対ERB16(2610 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 13 (1712 Hz) vs ERB 16 (2610 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0088 安定度 0.917: ERB11(1277 Hz)帯のエネルギーが10 ms後の30 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 30 ms at 10 ms later
- |w|=0.0080 安定度 0.917: ERB11(1277 Hz)帯のエネルギーが10 ms後の40 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 40 ms at 10 ms later
- |w|=0.0075 安定度 0.75: ERB12(1481 Hz)対ERB16(2610 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 16 (2610 Hz) ratio mean over 50 ms at current frame
- |w|=0.0067 安定度 0.75: ERB10(1098 Hz)帯のエネルギーが10 ms後の10 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 10 ms at 10 ms later
- |w|=0.0060 安定度 0.5: ERB10(1098 Hz)帯のエネルギーが10 ms前の20 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 20 ms at 10 ms earlier
- |w|=0.0049 安定度 0.667: ERB13(1712 Hz)対ERB16(2610 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 13 (1712 Hz) vs ERB 16 (2610 Hz) ratio mean level over 30 ms at current frame
- |w|=0.0047 安定度 0.667: ERB10(1098 Hz)帯のエネルギーが10 ms後の100 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 100 ms at 10 ms later
- |w|=0.0040 安定度 0.75: ERB10(1098 Hz)帯のエネルギーが10 ms前の10 ms窓で平均レベル / ERB 10 (1098 Hz) energy mean level over 10 ms at 10 ms earlier
- |w|=0.0036 安定度 0.75: ERB16(2610 Hz)対ERB12(1481 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 12 (1481 Hz) ratio mean over 50 ms at current frame
- |w|=0.0029 安定度 0.917: ERB11(1277 Hz)帯のエネルギーが10 ms後の20 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 20 ms at 10 ms later
- |w|=0.0024 安定度 0.333: ERB16(2610 Hz)対ERB11(1277 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 11 (1277 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0023 安定度 0.833: ERB11(1277 Hz)帯のエネルギーが現フレームの20 ms窓で平均レベル / ERB 11 (1277 Hz) energy mean level over 20 ms at current frame
- |w|=0.0019 安定度 0.583: ERB16(2610 Hz)対ERB13(1712 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 16 (2610 Hz) vs ERB 13 (1712 Hz) ratio mean over 30 ms at current frame

### /o/（36 本）

- |w|=0.1026 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0891 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0713 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が現フレームの10 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 10 ms at current frame
- |w|=0.0681 安定度 1: ERB9(940 Hz)対ERB12(1481 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0670 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 80 ms at 20 ms later
- |w|=0.0664 安定度 1: ERB12(1481 Hz)対ERB9(940 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 9 (940 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0632 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 30 ms at current frame
- |w|=0.0600 安定度 1: ERB9(940 Hz)対ERB12(1481 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0569 安定度 1: ERB9(940 Hz)対ERB12(1481 Hz)の比が現フレームの10 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 10 ms at current frame
- |w|=0.0561 安定度 1: ERB12(1481 Hz)対ERB9(940 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 9 (940 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0388 安定度 1: ERB9(940 Hz)対ERB12(1481 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 30 ms at current frame
- |w|=0.0381 安定度 1: ERB12(1481 Hz)対ERB8(801 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 8 (801 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0379 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が10 ms前の10 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 10 ms at 10 ms earlier
- |w|=0.0361 安定度 1: ERB12(1481 Hz)対ERB9(940 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 9 (940 Hz) ratio mean over 30 ms at current frame
- |w|=0.0361 安定度 1: ERB8(801 Hz)対ERB12(1481 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 12 (1481 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0361 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 50 ms at current frame
- |w|=0.0330 安定度 1: ERB9(940 Hz)対ERB12(1481 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 80 ms at 20 ms later
- |w|=0.0330 安定度 1: ERB12(1481 Hz)対ERB9(940 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 9 (940 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0327 安定度 1: ERB8(801 Hz)対ERB11(1277 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 11 (1277 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0325 安定度 1: ERB8(801 Hz)対ERB12(1481 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 12 (1481 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0323 安定度 1: ERB12(1481 Hz)対ERB8(801 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 8 (801 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0305 安定度 1: ERB8(801 Hz)対ERB11(1277 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 11 (1277 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0273 安定度 1: ERB8(801 Hz)対ERB11(1277 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 11 (1277 Hz) ratio mean over 30 ms at 20 ms later
- |w|=0.0243 安定度 1: ERB8(801 Hz)対ERB11(1277 Hz)の比が20 ms後の30 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 11 (1277 Hz) ratio mean level over 30 ms at 20 ms later
- |w|=0.0223 安定度 1: ERB9(940 Hz)対ERB12(1481 Hz)の比が10 ms前の10 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 10 ms at 10 ms earlier
- |w|=0.0164 安定度 0.833: ERB12(1481 Hz)対ERB10(1098 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 10 (1098 Hz) ratio mean over 50 ms at 20 ms later
- |w|=0.0107 安定度 1: ERB10(1098 Hz)対ERB11(1277 Hz)の比が10 ms前の30 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 30 ms at 10 ms earlier
- |w|=0.0051 安定度 0.917: ERB9(940 Hz)対ERB10(1098 Hz)の比が20 ms後の50 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 10 (1098 Hz) ratio mean level over 50 ms at 20 ms later
- |w|=0.0050 安定度 0.917: ERB10(1098 Hz)対ERB11(1277 Hz)の比が20 ms後の10 ms窓で平均レベル / ERB 10 (1098 Hz) vs ERB 11 (1277 Hz) ratio mean level over 10 ms at 20 ms later
- |w|=0.0040 安定度 1: ERB8(801 Hz)対ERB12(1481 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 12 (1481 Hz) ratio mean over 30 ms at current frame
- |w|=0.0040 安定度 1: ERB12(1481 Hz)対ERB8(801 Hz)の比が現フレームの30 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 8 (801 Hz) ratio mean over 30 ms at current frame
- |w|=0.0011 安定度 0.917: ERB9(940 Hz)対ERB12(1481 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 9 (940 Hz) vs ERB 12 (1481 Hz) ratio mean level over 50 ms at current frame
- |w|=0.0011 安定度 0.917: ERB12(1481 Hz)対ERB9(940 Hz)の比が現フレームの50 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 9 (940 Hz) ratio mean over 50 ms at current frame
- |w|=0.0009 安定度 0.917: ERB8(801 Hz)対ERB12(1481 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 12 (1481 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0009 安定度 1: ERB12(1481 Hz)対ERB8(801 Hz)の比が20 ms後の80 ms窓で平均レベル / ERB 12 (1481 Hz) vs ERB 8 (801 Hz) ratio mean over 80 ms at 20 ms later
- |w|=0.0007 安定度 0.75: ERB8(801 Hz)対ERB11(1277 Hz)の比が現フレームの10 ms窓で平均レベル / ERB 8 (801 Hz) vs ERB 11 (1277 Hz) ratio mean level over 10 ms at current frame

## 主音素として一度も勝たなかったクラス

`u`, `e`, `N`, `cl`, `y`, `w`, `r`, `m`, `n`, `my`, `ny`, `s`, `sh`, `h`, `hy`, `f`, `z`, `j`, `ts`, `ch`, `p`, `py`, `t`, `k`, `ky`, `b`, `by`, `d`, `g`, `gy`

注: ライブラリ生成時に隣接 ERB 比と locus 用の比が一部重複しており、同じ文言の候補が複数残ることがある。
