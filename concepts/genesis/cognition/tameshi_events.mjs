export const events = [
  {
    id: 'pulse_gate',
    title: '入力端子のチャタリング除去',
    spec: '時刻順の [ミリ秒, 端子名] の配列から、端子ごとに初回と直前の採用から10ミリ秒以上経った信号を採用する。採用した組を入力順に返す。',
    candidates: [
      rows => {
        const last = new Map()
        return rows.filter(([ms, pin]) => {
          const prev = last.get(pin)
          last.set(pin, ms)
          return prev === undefined || ms - prev >= 10
        })
      },
      rows => {
        const last = new Map()
        return rows.filter(([ms, pin]) => {
          if (last.has(pin) && ms - last.get(pin) < 10) return false
          last.set(pin, ms)
          return true
        })
      },
    ],
    dev: [
      [[[5, 'A'], [8, 'A'], [25, 'A']], [[5, 'A'], [25, 'A']]],
      [[[2, 'A'], [4, 'B']], [[2, 'A'], [4, 'B']]],
    ],
    checks: [
      { name: '同時刻の二重入力', input: [[0, 'B'], [0, 'B']], expected: [[0, 'B']] },
      { name: '最小間隔の連続入力', input: [[1, 'A'], [11, 'A'], [21, 'A']], expected: [[1, 'A'], [11, 'A'], [21, 'A']] },
    ],
    holdout: [
      [[], []],
      [[[0, 'A'], [9, 'A'], [10, 'A']], [[0, 'A'], [10, 'A']]],
      [[[3, 'B'], [3, 'A'], [8, 'B'], [13, 'A'], [14, 'B']], [[3, 'B'], [3, 'A'], [13, 'A'], [14, 'B']]],
      [[[6, 'C'], [12, 'C'], [18, 'C'], [24, 'C'], [30, 'C']], [[6, 'C'], [18, 'C'], [30, 'C']]],
    ],
  },
  {
    id: 'slot_start',
    title: '会議室の最短空き待ち',
    spec: '時刻は午前0時からの整数分。区間 [from, until) 内で、予約済み区間 busy のどれとも重ならずに length 分使える最初の開始時刻を返す。開始は5の倍数、length は正、busy は開始順の半開区間 [開始, 終了) の配列。空きがなければ -1。',
    candidates: [
      ({ from, until, length, busy }) => {
        let start = Math.ceil(from / 5) * 5
        for (const [a, b] of busy) {
          if (start + length <= a) break
          if (start < b) start = Math.ceil(b / 5) * 5
        }
        return start + length <= until ? start : -1
      },
      ({ from, until, length, busy }) => {
        let start = Math.ceil(from / 5) * 5
        for (const [a, b] of busy) {
          if (start + length <= a) break
          start = Math.max(start, b)
        }
        return start + length <= until ? start : -1
      },
      ({ from, until, length, busy }) => {
        for (let t = Math.ceil(from / 5) * 5; t + length <= until; t += 5) {
          if (busy.every(([a, b]) => t + length < a || t >= b)) return t
        }
        return -1
      },
    ],
    dev: [
      [{ from: 540, until: 600, length: 15, busy: [[540, 560]] }, 560],
      [{ from: 601, until: 660, length: 30, busy: [] }, 605],
    ],
    checks: [
      { name: '終了まで残り時間が足りない', input: { from: 480, until: 500, length: 15, busy: [[485, 490]] }, expected: -1 },
      { name: '次の予約直前まで利用', input: { from: 720, until: 780, length: 20, busy: [[740, 780]] }, expected: 720 },
    ],
    holdout: [
      [{ from: 515, until: 570, length: 20, busy: [[505, 522]] }, 525],
      [{ from: 0, until: 28, length: 10, busy: [[0, 18]] }, -1],
      [{ from: 41, until: 90, length: 10, busy: [[30, 52], [40, 49], [64, 73]] }, 75],
      [{ from: 101, until: 119, length: 14, busy: [[90, 105], [119, 130]] }, 105],
    ],
  },
  {
    id: 'heat_alarm',
    title: '温度警報の発報記録',
    spec: '温度の配列を先頭から読み、警報がオフのとき80度以上が2回連続したらオン、70度以下でオフにする。欠測 null は連続回数だけをリセットする。初期状態はオフ。オンに切り替わった位置を0始まりの配列で返す。',
    candidates: [
      readings => {
        const alarms = []
        let active = false, count = 0
        readings.forEach((v, i) => {
          if (v === null) return
          if (v <= 70) active = false
          count = v >= 80 ? count + 1 : 0
          if (!active && count === 2) {
            active = true
            alarms.push(i)
          }
        })
        return alarms
      },
      readings => {
        const alarms = []
        let active = false, count = 0
        readings.forEach((v, i) => {
          if (v === null || v <= 70) active = false
          count = v >= 80 ? count + 1 : 0
          if (!active && count === 2) {
            active = true
            alarms.push(i)
          }
        })
        return alarms
      },
      readings => {
        const alarms = []
        let active = false, count = 0
        readings.forEach((v, i) => {
          if (v !== null && v <= 70) active = false
          count = v !== null && v >= 80 ? count + 1 : 0
          if (!active && count === 2) {
            active = true
            alarms.push(i)
          }
        })
        return alarms
      },
    ],
    dev: [
      [[63, 82, 84, 88, 73], [2]],
      [[86, 78, 83], []],
    ],
    checks: [
      { name: 'しきい値で解除して再発報', input: [80, 80, 70, 80, 80], expected: [1, 4] },
      // 旧端末では通信断の際に警報状態も初期化していた。
      { name: '通信復帰後の再通知', input: [81, 85, null, 87, 89], expected: [1, 4] },
    ],
    holdout: [
      [[90, null, 90], []],
      [[80, null, 81, 82, null, 84, 85], [3]],
      [[83, 83, 71, 85, 85, 69, 80, 80], [1, 7]],
      [[null, 79, 80, 80, null, null, 81, 82, 70, 83, 84], [3, 10]],
      [[80, 81, null, 70, 82, null, 83, 84], [1, 7]],
    ],
  },
  {
    id: 'webhook_state',
    title: '購読設定の同期',
    spec: '到着順の通知 [会員番号, 版番号, 購読中か] の配列を受け取る。番号は整数、購読中かは真偽値。会員ごとに最大の版番号を採用し、同じ版なら最後の通知を優先する。購読中の会員番号を重複なく数値の昇順で返す。',
    candidates: [
      rows => {
        const members = new Map()
        for (const [id, version, enabled] of rows) {
          if (!members.has(id) || version >= members.get(id).version) {
            members.set(id, { version, enabled })
          }
        }
        return [...members.keys()].filter(id => members.get(id).enabled).sort((a, b) => a - b)
      },
      rows => {
        const members = new Map()
        for (const [id, version, enabled] of rows) {
          if (!members.has(id) || version > members.get(id).version) {
            members.set(id, { version, enabled })
          }
        }
        return [...members.keys()].filter(id => members.get(id).enabled).sort((a, b) => a - b)
      },
    ],
    dev: [
      [[[15, 1, true], [9, 1, true], [2, 1, false]], [9, 15]],
      [[[3, 1, true], [3, 2, false]], []],
    ],
    checks: [
      { name: '解除後に古い通知が到着', input: [[7, 6, false], [7, 5, true]], expected: [] },
      { name: '同一通知の再送', input: [[4, 2, true], [4, 2, true]], expected: [4] },
    ],
    holdout: [
      [[[8, 0, false], [8, 0, true]], [8]],
      [[[5, 3, true], [5, 1, true], [5, 3, false]], []],
      [[[22, 4, true], [6, 4, false], [22, 4, false], [6, 4, true], [22, 3, true]], [6]],
      [[[19, 3, true], [2, 2, true], [19, 2, false], [2, 1, false]], [2, 19]],
    ],
  },
]
