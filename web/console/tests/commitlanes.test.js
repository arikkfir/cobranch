// Tests of which line each commit of a history is on (lib/commitlanes.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { commitLanes } from "../public/assets/lib/commitlanes.js";

// placed are the commits of history, each "sha parent parent", the newest first, as `at<comes|through>leaves`, and the lanes
// that run on under the last.
function placed(history) {
  const lanes = commitLanes(), drawn = history.map((line) => {
    const [sha, ...parents] = line.split(" "), { at, comes, through, leaves } = lanes.place({ sha, parents });
    return `${at}<${comes}|${through}>${leaves}`;
  });
  return { drawn, passing: lanes.passing(), laneCount: lanes.laneCount() };
}

test("the lanes of a history", async (t) => {
  const cases = [
    { name: "one line, from the newest commit to the first of all", history: ["c b", "b a", "a"], drawn: ["0<|>0", "0<0|>0", "0<0|>"], passing: [], laneCount: 1 },
    { name: "one line that runs on under the page's last commit", history: ["c b", "b a"], drawn: ["0<|>0", "0<0|>0"], passing: [0], laneCount: 1 },
    { name: "a branch that merged", history: ["m a b2", "b2 b1", "b1 a", "a"], drawn: ["0<|>0,1", "1<1|0>1", "1<1|0>1", "0<0,1|>"], passing: [], laneCount: 2 },
    { name: "two merges side by side, the second of which waits for a lane that ends", history: ["m2 m1 x", "m1 a y", "x a", "y a", "a"], drawn: ["0<|>0,1", "0<0|1>0,2", "1<1|0,2>1", "2<2|0,1>2", "0<0,1,2|>"], passing: [], laneCount: 3 },
    { name: "a lane that is free again takes the next line", history: ["m2 m1 x", "x", "m1 a y", "y a"], drawn: ["0<|>0,1", "1<1|0>", "0<0|>0,1", "1<1|0>1"], passing: [0, 1], laneCount: 2 },
    { name: "a merge of what another line leads to already", history: ["m2 m1 x", "m1 a x", "x a"], drawn: ["0<|>0,1", "0<0|1>0,1", "1<1|0>1"], passing: [0, 1], laneCount: 2 },
    { name: "a merge of three", history: ["m a b c"], drawn: ["0<|>0,1,2"], passing: [0, 1, 2], laneCount: 3 },
    { name: "two lines that start apart", history: ["b a", "c a"], drawn: ["0<|>0", "1<|0>1"], passing: [0, 1], laneCount: 2 },
  ];
  for (const { name, history, ...want } of cases) await t.test(name, () => assert.deepEqual(placed(history), want));
});
