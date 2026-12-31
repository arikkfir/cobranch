// Tests of the activity that the page on screen shows (lib/shownactivity.js): where a link to a thread or a message leads, and
// when one that goes on from a page to the next ends. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app } from "./support/shell.js";
import { h } from "../public/assets/lib/dom.js";
import { hasActivity, keepActivity, openActivity, stopGoneActivities } from "../public/assets/lib/shownactivity.js";

let openedHashes = [];
// openAt opens the page's activity as the address names one of its threads or messages.
const openAt = (hash) => { location.hash = hash; return openActivity(); };
const activityOf = (more = {}) => ({ el: h("section"), open: () => openedHashes.push(location.hash), ...more });

beforeEach(() => {
  app.replaceChildren();
  stopGoneActivities();
  openedHashes = [];
  location.href = "https://cobranch.test/acme/web/branches/x?tab=merge";
});

test("a thread, or a message, opens in the page's activity", () => {
  const activity = activityOf();
  hasActivity(activity);
  app.append(activity.el);
  openAt("#thread-t1");
  openAt("#message-m1");
  assert.deepEqual(openedHashes, ["#thread-t1", "#message-m1"]);
});

test("of two activities the last that shows opens it, and none where none does", () => {
  const under = activityOf(), over = activityOf({ open: () => openedHashes.push("over") });
  const panel = h("div", {}, over.el);
  app.append(under.el, panel);
  hasActivity(under);
  hasActivity(over);
  openAt("#thread-t1");
  panel.hidden = true;
  openAt("#thread-t2");
  under.el.remove();
  assert.equal(openAt("#thread-t3"), false);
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
