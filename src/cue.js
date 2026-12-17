// Shared by the deck selector and both lyric displays. Times are track seconds
// after applying the deck's lyric offset. Never advance from a previous frame.
(() => {
  'use strict';
  const rest = 3, hold = 1, preview = 1.5, tail = 3.5;

  // Some LRC and TTML lines include a lead-in or trailing silence around
  // precise word stamps. Keep the binary search ordered even on bad input.
  function startOf(rows, i) {
    const row = rows[i], start = row.words?.[0]?.start;
    return start > row.start && start < row.end && start < (rows[i+1]?.start ?? Infinity)
      ? start : row.start;
  }
  function endOf(row) {
    const last = row.words?.at(-1);
    return last && last.end > last.start && last.end < row.end ? last.end : row.end;
  }

  function latest(rows, t) {
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (startOf(rows, mid) <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  // Cues are half-open. On overlapping lines, the newer line takes over
  // permanently. Do not resurrect older lines when the newer one ends.
  globalThis.activeCueIndex = (rows, t) => {
    if (!rows?.length || !Number.isFinite(t)) return -1;
    const i = latest(rows, t);
    return i >= 0 && t < endOf(rows[i]) ? i : -1;
  };

  // Display holds and previews do not count as singing for deck selection.
  globalThis.visibleLyricCue = (rows, t) => {
    if (!rows?.length || !Number.isFinite(t)) return null;
    const index = latest(rows, t);
    const row = rows[index], next = rows[index + 1];
    const nextStart = next ? startOf(rows, index + 1) : Infinity;
    const end = row ? endOf(row) : -Infinity;
    const hasNext = nextStart - end <= rest;
    if (row && (hasNext || t < end + (next ? hold : tail))) {
      const start = startOf(rows,index);
      const hasPast = index > 0 && start - endOf(rows[index - 1]) <= rest;
      return {index, start, end, hasPast, hasNext, singing:t < end, waiting:false};
    }
    if (next && t >= nextStart - preview)
      return {index:index + 1, start:nextStart, end:endOf(next), hasPast:false, hasNext:false, singing:false, waiting:true};
    return null;
  };
})();
