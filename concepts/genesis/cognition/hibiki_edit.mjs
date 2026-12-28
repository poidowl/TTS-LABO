/** Exploratory table edit. It never updates the network or its certificates. */
import { lessons } from "./hibiki_net.mjs";
import { fixedFutures, followTable, words, inputChoices } from "./hibiki_rules.mjs";

export function measureEdit(original, edited) {
  const read = (table, x) => followTable(table, x).at(-1).y;
  const missed = lessons.filter(([x,y]) => read(edited,x) !== y).map(([x]) => x);
  let changed = 0, first = null;
  for (const x of words(1,8)) {
    if (read(edited,x) === read(original,x)) continue;
    changed++;
    first ??= x;
  }
  return { missed, changed, first, ...fixedFutures(edited) };
}

// Only for two distinct absorbing rows, one always open and one always shut.
// Redirect one outgoing edge per row. Do not assume that changing a loop
// eliminates every fixed future. Check the reachable subgraph from scratch.
export function tryExits(table) {
  const loops = [0,1].map(y => table.findIndex((edges,i) =>
    edges.every(e => e.y === y && e.to === i)));
  if (loops.includes(-1)) return null;
  const moves = loops.map(row => [0,1].flatMap(x => table.flatMap((_,to) =>
    to === row ? [] : [{ row, x, to }])));
  let tried = 0, kept = 0, best = [];
  const responseBy = {};
  for (const first of moves[0]) for (const second of moves[1]) {
    const edited = table.map(edges => edges.map(e => ({...e})));
    const edits = [first,second];
    for (const m of edits) edited[m.row][m.x].to = m.to;
    tried++;
    if (fixedFutures(edited).locks.length) continue;
    if (lessons.some(([x,y]) => followTable(edited,x).at(-1).y !== y)) continue;
    kept++;
    const { longest } = inputChoices(edited);
    const key = longest ?? "unresponsive";
    responseBy[key] = (responseBy[key] ?? 0) + 1;
    const { changed, first: example } = measureEdit(table,edited);
    if (!best.length || changed < best[0].changed) best = [];
    if (!best.length || changed === best[0].changed) best.push({ edits, changed, example });
  }
  return { tried, kept, best, responseBy };
}
