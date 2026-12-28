export const counts = [
  {
    id: 'bike_rental',
    title: 'レンタサイクルの利用料',
    spec: '利用時間を分単位の非負整数で受け取る。最初の30分は無料で、超過分は15分ごとに120円とし、15分未満の端数は切り上げる。上限を1,000円として利用料を円で返す。',
    candidates: [
      x => Math.min(1200, 120 * Math.floor((Math.max(0, x - 30) + 14) / 15)),
      x => Math.min(1000, 120 * Math.floor((Math.max(0, x - 30) + 14) / 15)),
    ],
    dev: [[0, 0], [80, 480]],
    checks: [
      { name: '無料時間を15分超過', input: 45, expected: 120 },
      // 料金改定前の上限は1,200円だった。
      { name: '長時間の利用', input: 160, expected: 1080 },
    ],
    holdout: [[30, 0], [31, 120], [46, 240], [150, 960], [151, 1000], [228, 1000]],
  },
  {
    id: 'branch_stock',
    title: '全店舗の店頭販売可能数',
    spec: '同じ商品の店舗別の［在庫数, 予約数］を配列で受け取る。各数は非負整数で、予約数が在庫数を超える場合もある。予約分はその店舗だけで確保し、他店からは補充しない。店頭で販売できる残りの個数を全店舗で合計して返す。',
    candidates: [
      x => x.reduce((total, [stock, booked]) => total + Math.max(0, stock - booked), 0),
      x => Math.max(0, x.reduce((total, [stock, booked]) => total + stock - booked, 0)),
    ],
    dev: [
      [[[8, 3], [6, 2]], 9],
      [[[4, 4]], 0],
    ],
    checks: [
      { name: '予約のない店舗', input: [[3, 0], [7, 0]], expected: 10 },
      { name: '単独店舗での予約超過', input: [[2, 5]], expected: 0 },
    ],
    holdout: [
      [[], 0],
      [[[2, 6], [8, 1]], 7],
      [[[1, 0], [0, 9], [3, 3]], 1],
      [[[4, 8], [2, 3]], 0],
      [[[10, 2], [5, 6], [3, 1]], 10],
    ],
  },
  {
    id: 'receipt_tax',
    title: '持ち帰り弁当の税込合計',
    spec: 'レシートの各明細を［税抜単価（円）, 個数］で表した配列を受け取る。単価と個数は非負整数。各明細の税抜小計に8％を掛け、明細ごとに1円未満を切り捨てた税額を加えて、税込総額を円で返す。',
    candidates: [
      x => Math.floor(x.reduce((sum, [price, qty]) => sum + price * qty, 0) * 108 / 100),
      x => x.reduce((sum, [price, qty]) => sum + Math.floor(price * 108 / 100) * qty, 0),
      x => x.reduce((sum, [price, qty]) => sum + Math.floor(price * qty * 108 / 100), 0),
    ],
    dev: [
      [[[500, 2], [250, 1]], 1350],
      [[], 0],
    ],
    checks: [
      { name: '同じ弁当を二つ購入', input: [[549, 2]], expected: 1185 },
      { name: '別明細の端数', input: [[499, 1], [699, 1]], expected: 1292 },
    ],
    holdout: [
      [[[512, 3], [324, 2]], 2357],
      [[[405, 3]], 1312],
      [[[411, 2], [509, 2]], 1986],
      [[[501, 25], [313, 1], [105, 5]], 14432],
      [[[624, 4], [323, 0], [457, 2]], 3682],
    ],
  },
  {
    id: 'bottle_vouchers',
    title: '空き瓶回収の引換券',
    spec: 'ある客が来店ごとに持ち込んだ空き瓶の本数を、非負整数の配列で順に受け取る。初回の繰り越しは0本。毎回、繰り越し分と合わせて5本につき引換券を1枚発行し、余りは次回に繰り越す。各回で新たに発行した枚数を順に配列で返す。',
    candidates: [
      x => x.reduce(({ carry, issued }, n) => ({
        carry: (carry + n) % 5,
        issued: [...issued, Math.floor((carry + n) / 5)],
      }), { carry: 0, issued: [] }).issued,
      x => x.map(n => Math.floor(n / 5)),
    ],
    dev: [
      [[5, 0, 10], [1, 0, 2]],
      [[6, 3], [1, 0]],
    ],
    checks: [
      { name: '二回の来店でちょうど一枚', input: [4, 1], expected: [0, 1] },
    ],
    holdout: [
      [[], []],
      [[3, 3, 3, 3], [0, 1, 0, 1]],
      [[1, 15, 4], [0, 3, 1]],
      [[4, 0, 11, 2], [0, 0, 3, 0]],
      [[16, 9, 10], [3, 2, 2]],
    ],
  },
]
