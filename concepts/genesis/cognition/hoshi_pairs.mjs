const sum = bits => bits.reduce((total, bit) => total + bit, 0);
const decode = bits => bits.reduce((value, bit) => 2 * value + bit, 0);
const smooth = (bits, left, right) => bits.map((bit, i) =>
  ((bits[i - 1] ?? left) + bit + (bits[i + 1] ?? right)) / 3
);

export const blindPairs = [
  {
    id: 'alert', title: 'ログイン失敗の警告', seed: [1, 1, 0], same: false,
    a: x => [Number(sum(x) >= 2)],
    b: x => [Number(x.some((bit, i) => bit && x[i - 1]))],
  },
  {
    id: 'sensor', title: 'センサーの移動平均', seed: [0, 1, 0], same: false,
    a: x => smooth(x, 0, 0),
    b: x => smooth(x, x[0], x[x.length - 1]),
  },
  {
    id: 'log', title: '監視ログの3件表示', seed: [1, 0, 0], same: false,
    a: x => x.slice(0, 3),
    b: x => x.slice(-3),
  },
  {
    id: 'runs', title: '稼働区間の個数', seed: [0, 1, 1], same: true,
    a: x => [x.filter((bit, i) => bit && !x[i - 1]).length],
    b: x => [(x.join('').match(/1+/g) ?? []).length],
  },
  {
    id: 'flags', title: '通信フラグの数値化', seed: [1, 0, 1], same: false,
    a: x => [decode(x)],
    b: x => [decode([...x].reverse())],
  },
];
