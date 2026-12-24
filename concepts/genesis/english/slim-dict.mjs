// CMUdict is sorted by spelling. Adjacent entries often share prefixes in
// both columns. Encode the prefix length in one printable character, then
// append the new suffix. Each phone, including stress, has its own symbol.
const symbol = i => String.fromCharCode(33 + i);
const index = c => c.charCodeAt(0) - 33;

function compact(column) {
  return column.map((s, i) => {
    const prev = column[i - 1] ?? "";
    let n = 0;
    while (n < s.length && s[n] === prev[n]) n++;
    return symbol(n) + s.slice(n);
  });
}

// Build time only. Store the two columns separately so gzip sees a longer
// history of similar suffixes. The first line is the phone symbol table.
export function packCMU(entries) {
  const codes = new Map();
  const readings = Array.from(entries.values(), phones => phones.map(p => {
    if (!codes.has(p)) codes.set(p, symbol(codes.size));
    return codes.get(p);
  }).join(""));
  return [Array.from(codes.keys()).join(" "), ...compact([...entries.keys()]),
    ...compact(readings)].join("\n");
}

export function parsePackedCMU(text) {
  const rows = text.split("\n");
  const phones = rows[0].split(" ");
  const count = (rows.length - 1) / 2;
  if (!Number.isInteger(count) || !count) throw Error("Incomplete English dictionary");
  const expand = (prev, row) => prev.slice(0, index(row)) + row.slice(1);
  const entries = new Map();
  let word = "", reading = "";
  for (let i = 1; i <= count; i++) {
    word = expand(word, rows[i]);
    reading = expand(reading, rows[i + count]);
    entries.set(word, Array.from(reading, c => phones[index(c)]));
  }
  return entries;
}
