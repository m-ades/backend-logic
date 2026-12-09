// drops start at three scores and at least one always counts
export function dropLowest(values, dropLowestN, compare = (a, b) => a - b) {
  const sorted = [...values].sort(compare);
  if (sorted.length < 3) return sorted;
  return sorted.slice(Math.min(dropLowestN, sorted.length - 1));
}
