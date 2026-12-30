// The lines that the commits of a history are on (pages/repo/commits.js), which run side by side while branches are apart. Each
// has a lane, counted from 0, which is that of the first commit and of its first parents.

// commitLanes places the commits of a history, which it is given one by one, a child before its parents. place(commit) is
// where a commit stands, as commitGraph (lib/ui/code.js) draws it: at, its lane, through, the lanes that pass it by, comes,
// those that lead down to it, and leaves, those that lead on from it to its parents. passing() are the lanes that run on
// under the last one placed, to commits still to come, and laneCount() how many lanes there were side by side at most.
export function commitLanes() {
  let awaited = [], count = 1; // the SHA of the commit that each lane leads to, null for one that ended
  const lanesOf = (isOne) => awaited.flatMap((sha, lane) => (isOne(sha) ? [lane] : []));
  const isRunning = (sha) => sha !== null;
  // laneTo is the lane that leads to the commit sha, or else the first free one, from now on.
  const laneTo = (sha) => {
    const known = awaited.indexOf(sha), lane = known >= 0 ? known : awaited.includes(null) ? awaited.indexOf(null) : awaited.length;
    awaited[lane] = sha;
    return lane;
  };
  const place = ({ sha, parents: [first, ...others] }) => {
    const comes = lanesOf((s) => s === sha), at = comes.length ? comes[0] : laneTo(sha), through = lanesOf((s) => isRunning(s) && s !== sha);
    count = Math.max(count, awaited.length);
    awaited = awaited.map((s, lane) => (lane === at ? first ?? null : s === sha ? null : s));
    const leaves = [...(first ? [at] : []), ...others.map(laneTo)];
    while (awaited.length && !isRunning(awaited.at(-1))) awaited.pop();
    count = Math.max(count, awaited.length);
    return { at, through, comes, leaves };
  };
  return { place, passing: () => lanesOf(isRunning), laneCount: () => count };
}
