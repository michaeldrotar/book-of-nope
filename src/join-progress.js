// Finished levels are only ever added, and the place is wherever the player went last. So it doesn't matter how often two devices' progress is
// joined, or in what order. The database and the browser both use this.
const when = ({ at, movedAt }) => movedAt ?? (at === undefined ? -1 : 0);

// `done` holds the IDs of finished levels, `at` is the player's place, and `movedAt` is when they went there.
export function joinProgress(one, other) {
  const { at, movedAt } = when(other) > when(one) ? other : one;
  return { done: [...new Set([...one.done, ...other.done])], at, movedAt };
}
