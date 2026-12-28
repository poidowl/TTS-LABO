export const texts = [
  {
    id: 'tag_list',
    title: '投稿タグの整理',
    spec: '文字列を半角・全角のカンマで分割し、各項目を trim する。空文字と完全一致の重複を除き、初出順の配列を返す。',
    candidates: [
      x => [...new Set(x.split(',').map(s => s.trim()).filter(Boolean))],
      x => [...new Set(x.split(/[,，]/).map(s => s.trim()).filter(Boolean))],
      x => [...new Set(x.normalize('NFKC').split(',').map(s => s.trim()).filter(Boolean))]
    ],
    dev: [
      ['旅, 写真,旅', ['旅', '写真']],
      [' , ,', []]
    ],
    checks: [
      { name: '全角カンマの貼り付け', input: '春，夏,秋', expected: ['春', '夏', '秋'] },
      { name: '空白を除いてから重複判定', input: '猫,　猫　', expected: ['猫'] }
    ],
    holdout: [
      ['Ａ,B,A，Ｂ', ['Ａ', 'B', 'A', 'Ｂ']],
      ['Java,java，Java', ['Java', 'java']],
      ['，	，', []],
      ['東京　駅, 東京 駅 ， 東京　駅', ['東京　駅', '東京 駅']],
      ['犬、猫，魚', ['犬、猫', '魚']]
    ]
  },
  {
    id: 'label_preview',
    title: '商品ラベルの省略表示',
    spec: '文字列が Unicode コードポイントで4個以内ならそのまま返す。5個以上なら先頭4個の後ろに「…」を付ける。',
    candidates: [
      x => {
        const chars = Array.from(x)
        return chars.length <= 4 ? x : chars.slice(0, 4).join('') + '…'
      },
      x => x.length <= 4 ? x : x.slice(0, 4) + '…'
    ],
    dev: [
      ['文房具', '文房具'],
      ['折りたたみ傘', '折りたた…']
    ],
    checks: [
      { name: '上限ちょうどの品名', input: '青りんご', expected: '青りんご' },
      { name: '先頭の絵文字も一つと数える', input: '🍎りんご', expected: '🍎りんご' }
    ],
    holdout: [
      ['🍊🍋🍏🍇桃', '🍊🍋🍏🍇…'],
      ['茶🍵セット', '茶🍵セッ…'],
      ['Cafe\u0301', 'Cafe…'],
      ['👟赤い靴', '👟赤い靴'],
      ['', '']
    ]
  },
  {
    id: 'price_import',
    title: '価格履歴の取り込み',
    spec: '各行が [商品コード文字列, 更新時刻の整数, 価格の整数] の配列から、コードごとに時刻が最大の行を残す。同時刻なら後の行を優先し、コードの初出順に行の配列を返す。',
    candidates: [
      x => [...new Map(x.map(row => [row[0], row])).values()],
      x => {
        const rows = new Map()
        for (const row of x) {
          const prev = rows.get(row[0])
          if (!prev || prev[1] < row[1]) rows.set(row[0], row)
        }
        return [...rows.values()]
      },
      x => {
        const rows = new Map()
        for (const row of x) {
          const prev = rows.get(row[0])
          if (!prev || prev[1] <= row[1]) rows.set(row[0], row)
        }
        return [...rows.values()]
      }
    ],
    dev: [
      [[['A', 1, 50], ['B', 2, 80], ['A', 3, 55]], [['A', 3, 55], ['B', 2, 80]]]
    ],
    checks: [
      { name: '古い価格の遅延到着', input: [['C', 7, 60], ['C', 5, 40]], expected: [['C', 7, 60]] },
      // 旧仕様では、同時刻の再送はすべて無視していた。
      { name: '同時刻の再送', input: [['D', 8, 15], ['D', 8, 20]], expected: [['D', 8, 15]] }
    ],
    holdout: [
      [[], []],
      [[['9', 0, 90], ['1', 1, 10]], [['9', 0, 90], ['1', 1, 10]]],
      [[['X', 4, 30], ['X', 4, 0], ['X', 2, 20]], [['X', 4, 0]]],
      [[['b', 1, 1], ['a', 5, 5], ['b', 3, 3], ['a', 5, 7]], [['b', 3, 3], ['a', 5, 7]]]
    ]
  },
  {
    id: 'csv_cell',
    title: 'CSVのセル出力',
    spec: '文字列に半角カンマ、半角二重引用符、CR、LF のいずれかがあれば、半角二重引用符をすべて二つに重ねてから全体を半角二重引用符で囲む。それ以外は元の文字列を返す。',
    candidates: [
      x => /[,"\n]/.test(x) ? '"' + x.replaceAll('"', '""') + '"' : x,
      x => /[,"\r\n]/.test(x) ? '"' + x.replaceAll('"', '""') + '"' : x
    ],
    dev: [
      ['管理部', '管理部'],
      ['千代田区,東京', '"千代田区,東京"']
    ],
    checks: [
      { name: '引用符入りの型番', input: '12"型', expected: '"12""型"' },
      { name: 'Windowsの改行を保持', input: '上\r\n下', expected: '"上\r\n下"' }
    ],
    holdout: [
      ['北\r南', '"北\r南"'],
      ['"A","B"', '"""A"",""B"""'],
      ['  a，b  ', '  a，b  '],
      ['\n', '"\n"'],
      ['', '']
    ]
  }
]
