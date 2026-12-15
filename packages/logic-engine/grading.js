// return the minimum score count needed to drop grades or null for a zero or invalid drop count
export function dropStartsAt(dropLowestN) {
  return Number.isInteger(dropLowestN) && dropLowestN > 0 ? dropLowestN + 1 : null;
}

// return a sorted copy and drop the lowest scores only if at least one would remain
export function dropLowest(values, dropLowestN, compare = (a, b) => a - b) {
  const threshold = dropStartsAt(dropLowestN);
  const sorted = [...values].sort(compare);
  return threshold !== null && sorted.length >= threshold ? sorted.slice(dropLowestN) : sorted;
}
