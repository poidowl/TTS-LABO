// Duration changes only after selecting a route; learned durations are
// simple summaries of scheduled intervals from a local duration table.
const hard = new Set([
  "k",
  "s",
  "sh",
  "t",
  "ts",
  "ch",
  "h",
  "f",
  "p",
  "ky",
  "hy",
  "py",
]);
const kind = (x) =>
  x === "#" ? "end" : x === "" ? "v" : hard.has(x) ? "h" : "g";
const before = (v) =>
  v === "cl" ? "cl" : v === "#" ? "edge" : v === "N" ? "n" : "mid";
function clock(p, table, i) {
  const [c, v] = p[i],
    last = i + 1 === p.length;
  const left = i ? p[i - 1][1] : "#",
    right = last ? "#" : p[i + 1][0];
  function value(...keys) {
    for (let k = keys.length - 1; k >= 0; k--) {
      const item = table[keys[k]];
      if (item) return item[1];
    }
    throw Error("発声時間の表が不足しています");
  }
  const c1 = "c." + c,
    c2 = c1 + "." + before(left);
  const onset = c ? value("c", c1, c2, c2 + "." + v) : 0;
  const closed = v === "cl" || v === "N";
  const brief = (v === "i" || v === "u") && hard.has(c) && hard.has(right);
  const root = "v." + (closed ? v : last ? "end" : brief ? "brief" : "keep");
  const pos = root + "." + kind(right);
  const end = pos + "." + v,
    exact = end + "." + right;
  const body = closed
    ? value("v", root, pos)
    : value("v", root, pos, end, exact, exact + "." + kind(c));
  return [onset, body];
}
export function intervals(reading, a) {
  const g = reading.map(a.phone);
  const p = g.map((_, i) => clock(g, a.timing, i));
  return p.map(([onset, body], i) =>
    i ? 0.5 * (p[i - 1][1] + body) + onset : 0,
  );
}
