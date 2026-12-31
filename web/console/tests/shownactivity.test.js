// Tests of the activity that the page on screen shows (lib/shownactivity.js): where a link to a thread or a message leads, and
// when one that goes on from a page to the next ends. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app } from "./support/shell.js";
import { h } from "../public/assets/lib/dom.js";
import { hasActivity, keepActivity, openMessage, openThread, stopGoneActivities } from "../public/assets/lib/shownactivity.js";

history.replaceState = (kept, title, address) => { location.href = new URL(address, location.href).href; };
let openedHashes = [];
const activityOf = (more = {}) => ({ el: h("section"), open: () => openedHashes.push(location.hash), ...more });

beforeEach(() => {
  app.replaceChildren();
  stopGoneActivities();
  openedHashes = [];
  location.href = "https://cobranch.test/acme/web/branches/x?tab=merge";
});

test("a thread, or a message, opens in the page's activity, which the address then names", () => {
  const activity = activityOf();
  hasActivity(activity);
  app.append(activity.el);
  openThread("t1");
  openMessage("m1");
  assert.deepEqual([openedHashes, location.search], [["#thread-t1", "#message-m1"], "?tab=merge"]);
});

test("of two activities the last that shows opens it, and none where none does", () => {
  const under = activityOf(), over = activityOf({ open: () => openedHashes.push("over") });
  const panel = h("div", {}, over.el);
  app.append(under.el, panel);
  hasActivity(under);
  hasActivity(over);
  openThread("t1");
  panel.hidden = true;
  openThread("t2");
  under.el.remove();
  openThread("t3");
  assert.deepEqual(openedHashes, ["over", "#thread-t2"]);
});

test("one that goes on to the next page ends once a page shows without it", () => {
  let stopCount = 0;
  const activity = activityOf({ stop: () => { stopCount++; } });
  hasActivity(activity);
  stopGoneActivities();
  assert.equal(stopCount, 0, "it was on no page yet");
  app.append(activity.el);
  keepActivity(activity.el);
  stopGoneActivities();
  assert.equal(stopCount, 0, "the page has it");
  activity.el.remove();
  stopGoneActivities();
  stopGoneActivities();
  assert.equal(stopCount, 1);
});
