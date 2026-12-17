// A control applies to all moras or to one inclusive, one-based span.
export function parseWisp(lines) {
  const rules = [];
  for (const line of lines) {
    const m = /^WISP (RISE|SWAY|PRESENCE|COUPLE) (0(?:\.\d+)?|1(?:\.\d+)?|2(?:\.0+)?)(?: AT ([1-9]\d*)(?:-([1-9]\d*))?)?$/.exec(line);
    if (!m) throw Error("Invalid WISP: " + line);
    const [,key,value,a,b=a] = m;
    const first = Number(a ?? 1), last = Number(b ?? Infinity);
    if (first > last || (a && !Number.isSafeInteger(last)) ||
        rules.some(r => r.key === key && first <= r.last && last >= r.first))
      throw Error("Overlapping or reversed WISP: " + line);
    rules.push({key, value:Number(value), first, last});
  }
  return rules;
}

export function controls(moras, rules) {
  for (const r of rules)
    if (r.last !== Infinity && r.last > moras.length) throw Error("WISP outside reading");
  return moras.map((_, i) => {
    const p = {RISE:1, SWAY:1, PRESENCE:1, COUPLE:1};
    for (const r of rules)
      if (r.first <= i+1 && i+1 <= r.last) p[r.key] = r.value;
    return p;
  });
}
