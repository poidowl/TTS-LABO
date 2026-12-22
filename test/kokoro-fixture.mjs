// Tiny artificial tables for port tests. None of the test sounds are
// evidence for naturalness, preference or successful speech recognition.
const U = { centres: {}, effects: {}, short: 14, long: 70 };
const A = { targets: {}, memory: {}, counts: {}, effects: {}, edges: {}, pairs: {}, stops: {}, variants: {} };
const seven = (f) => Array.from({ length: 7 }, (_, i) => f(i));
for (const name of ["other", "vow", "stop", "silent", "nasal", "fric"]) {
  A.memory[name] = { k: seven((j) => 0.5 / (j + 1)) };
}
for (const [i, name] of "d e k i t a cl N sh".split(" ").entries()) {
  const vowel = "e i a N".split(" ").includes(name);
  U.centres[name] = vowel ? 10 : 5;
  A.targets[name] = seven((j) => [
    ...Array.from({ length: 129 }, (_, n) => -n / 3 + Math.sin((n - i) * 0.16) * j),
    ...Array(5).fill(vowel ? 0.12 : 1),
    650,
    1500,
    3200,
    0.1,
    0.4,
    0.5,
    -36,
  ]);
  A.counts[name] = 7;
}
A.effects["after|i|k"] = {
  delta: seven(() => Array.from({ length: 141 }, (_, j) => (j === 135 ? 180 : j === 0 ? 1 : 0))),
};
const P = {
  base: [3, 0],
  modes: { pooled: { knots: Array.from({ length: 13 }, () => [3, 0]) } },
  inflections: {},
};
const rules = { version: 1, hop_ms: 10, U, A, P },
  unit = {
    height: 2,
    level: 3,
    logLength: Math.log(1.2),
    slope: 4,
    bow: 1,
    phraseMs: 1300,
    longMs: 700,
    shortMs: 140,
  };
export { rules, unit };
