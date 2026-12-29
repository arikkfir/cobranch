// The plan an issue's agent posts in the issue's conversation (Figma "Pattern/Plan", docs/cobranch/designs/issues.mdx,
// "Agents"): under the message that holds it, Approve and Ask for changes while it waits, then who answered it. Approving
// is one press, never a comment's words.

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { ago, whenExactly } from "./format.js";
import { pause, readTagged, untilShown } from "./live.js";
import { mentionMenu } from "./mentionmenu.js";
import { principal } from "./principal.js";
import { ghostButton, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";
import { textArea } from "./ui/forms.js";
import { statusIcon } from "./ui/status.js";

// planAnswers follows the work of an issue's agent at the API's path until signal stops it, for the messages of the
// issue's conversation: it answers of(message, thread), the element that goes under one of an agent's messages, which
// shows what became of the plan that message holds, if it holds one, and changes as the plan does. answers is whether the viewer
// may answer a plan; takeFiles adds a file pasted into what they ask for; fail(err, thread) says why an answer failed; and
// atBottom and keepDown keep a list that scrolls at its newest messages (lib/chat.js).
// Nothing is read until an agent posts.
export function planAnswers(path, { answers, takeFiles, signal, fail, atBottom, keepDown }) {
  const slots = new Map(); // what shows under each of the agents' messages, by the message's ID
  let drive = null, followed = false;
  const show = (d) => {
    if (drive && drive.id === d.id && d.version < drive.version) return;
    drive = d;
    const was = atBottom();
    slots.forEach(draw);
    keepDown(was);
  };
  // draw shows slot's plan as it now is. What the viewer writes to ask for changes stays while the plan waits.
  const draw = (slot) => {
    const plan = drive?.plans.find((p) => p.messageID === slot.message.id);
    const source = plan ? [plan.state, plan.answeredAt, slot.message.deletedAt].join() : "";
    if (slot.source === source) return;
    slot.source = source;
    slot.el.hidden = !plan;
    slot.el.replaceChildren(...(!plan ? [] : plan.state === "waiting" && answers ? waiting(slot, plan) : [answerLine(plan)]));
  };
  // send answers slot's plan, which shows as the API then answers it.
  const send = (slot, plan, answer, body) => {
    // The first button sends it; the others wait.
    const [sender, ...others] = slot.el.querySelectorAll("button");
    showBusy(sender);
    others.forEach((b) => { b.disabled = true; });
    return api("POST", path + "/plans/" + plan.number + "/" + answer, body).then(show, (err) => {
      showReady(sender);
      others.forEach((b) => { b.disabled = false; });
      fail(err, slot.thread);
    });
  };
  // waiting is a plan that waits, for a viewer who may answer it: Approve, unless its message was deleted since, so nobody
  // can read what they would approve, and Ask for changes, which opens what to ask for.
  const waiting = (slot, plan) => {
    const actions = h("div", { class: "plan-answer-actions" },
      slot.message.deletedAt ? null : primaryButton("Approve", { size: "xs", onclick: () => send(slot, plan, "approve") }),
      secondaryButton("Ask for changes", { size: "xs", onclick: () => {
        const form = asking(slot, plan, () => form.replaceWith(actions));
        actions.replaceWith(form);
        form.querySelector("textarea").focus();
      } }));
    return [planAsks(plan, actions)];
  };
  const asking = (slot, plan, cancel) => {
    const text = mentionMenu(textArea({ required: true, maxlength: 20000, rows: 4, placeholder: "What should change?", "aria-label": "What should change?" }));
    takeFiles?.(text, (err) => fail(err, slot.thread));
    return h("form", { class: "plan-answer-form", onsubmit: (e) => {
      e.preventDefault();
      send(slot, plan, "request-changes", { body: text.value });
    } }, markCode(text), h("div", { class: "plan-answer-actions" }, primaryButton("Ask for changes", { size: "xs", type: "submit" }),
      ghostButton("Cancel", { size: "xs", onclick: cancel })));
  };
  // follow reads the work again as it changes. An issue without any stops it, until an agent posts again, and so does a
  // viewer who may not read it.
  const follow = async () => {
    followed = true;
    let tag = null, delay = 1000;
    while (!signal.aborted) {
      await untilShown();
      try {
        const answer = await readTagged(path, tag, tag ? 15 : 0, signal);
        if (answer) {
          tag = answer.tag;
          show(answer.data);
        }
        delay = 1000;
      } catch (err) {
        if (err.status === 404) followed = false;
        if (signal.aborted || [401, 403, 404].includes(err.status)) return;
        delay = await pause(delay);
      }
    }
  };
  return (message, thread) => {
    const slot = slots.get(message.id) || { el: h("div", { class: "plan-answer", hidden: true }), source: "" };
    slots.set(message.id, Object.assign(slot, { message, thread }));
    draw(slot);
    if (!followed) follow();
    return slot.el;
  };
}

const waitsWords = (plan) => "Plan " + plan.number + " waits for a yes";

// planAsks is the Notice in which a plan that waits asks whoever may answer it, over answer: its buttons, or the form of
// what should change.
export const planAsks = (plan, answer) => noticeWith({ tone: "ai", title: waitsWords(plan), beneath: answer });

// answerLine is what became of a plan, in a line after its icon: that it waits, for whoever may not answer it, or who
// answered it and when.
export function answerLine(plan) {
  const answered = (words) => [plan.answeredBy ? principal(plan.answeredBy) : "Someone since gone", " " + words + " ",
    h("time", { datetime: plan.answeredAt, title: whenExactly(plan.answeredAt) }, ago(plan.answeredAt))];
  const [glyph, tone, words] = {
    waiting: () => ["hand", "warning", waitsWords(plan)],
    approved: () => ["badge-check", "success", answered("approved it")],
    changes_asked: () => ["circle-alert", "warning", answered("asked for changes")],
    replaced: () => ["circle-slash", "neutral", "A newer plan took its place"],
    closed: () => ["circle-slash", "neutral", "The agent’s work ended before anyone answered it"],
  }[plan.state]();
  return h("div", { class: "plan-answer-line" }, statusIcon(tone, glyph), h("span", {}, words));
}
