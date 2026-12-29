// One timeline in 10 ms hops. Languages supply phone identities and durations;
// the clock owns the half-open intervals and the bound on the complete score.
export function phoneClock(limit = 6000) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error("Invalid phone clock limit");
  const events = [];
  let now = 0;
  function append(event, hops) {
    if (!Number.isSafeInteger(hops) || hops <= 0) throw Error("Invalid phone duration");
    if (hops > limit - now) throw RangeError("Split text into phrases under " + limit / 100 + " seconds");
    events.push({ ...event, lo: now, hi: now + hops });
    now += hops;
  }
  return { events, append, get hops() { return now; } };
}

export function checkSpans(events, limit) {
  let end = 0;
  for (const [i, e] of events.entries()) {
    if (e.lo !== end || !Number.isSafeInteger(e.hi) || e.hi <= end || e.hi > limit)
      throw Error("Expected contiguous phone spans at " + i);
    end = e.hi;
  }
  return end;
}

// Never carry coarticulation through a rest. Readers may use the neighbors,
// the phrase contour, or a state returned by the preceding phone.
export function realizePhones(events, isRest, realize) {
  checkSpans(events, 6000);
  const frames = [];
  for (let start = 0; start < events.length;) {
    if (isRest(events[start])) {
      while (frames.length < events[start].hi) frames.push(null);
      start++;
      continue;
    }
    let end = start + 1;
    while (end < events.length && !isRest(events[end])) end++;
    const begin = events[start].lo, size = events[end - 1].hi - begin;
    let carry = null;
    for (let i = start; i < end; i++) {
      const e = events[i];
      const part = realize(e, { begin, size, carry,
        prev: i > start ? events[i - 1] : undefined,
        next: i + 1 < end ? events[i + 1] : undefined });
      if (part.frames.length !== e.hi - e.lo) throw Error("Wrong frame count at phone " + i);
      frames.push(...part.frames);
      carry = part.carry;
    }
    start = end;
  }
  return frames;
}
