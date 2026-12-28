// The plan an issue's agent posts in the issue's conversation (Figma "Pattern/Plan", docs/cobranch/designs/issues.mdx,
// "Agents"): under the message that holds it, while it waits, a box for what the viewer answers, with Approve and Ask
// for changes, then who answered it. Approving is a press, never a comment's words.

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { ago, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { pause, readTagged, untilShown } from "./live.js";
import { mentionMenu } from "./mentionmenu.js";
import { principal } from "./principal.js";

// planAnswers follows the work of an issue's agent at the API's path until signal stops it, for the messages of the
// issue's conversation. It answers three functions. under(message, thread) is the element that goes under one of an
// agent's messages, which shows what became of the plan that message holds, if it holds one, and changes as the plan
// does. waiting() is the plan that waits for the viewer's answer, with its agent, or null. focus(threadID) puts the
// viewer in the box of the plan that waits for them, in that thread or, without one, in any, and says whether there is one.
// answers is whether the viewer may answer a plan; takeFiles adds a file pasted into what they answer; changed() hears
// that the work changed; fail(err, thread) says why an answer failed; and atBottom and keepDown keep a list that scrolls
// at its newest messages (lib/chat.js). Nothing is read until an agent posts.
export function planAnswers(path, { answers, takeFiles, signal, changed = () => {}, fail, atBottom, keepDown }) {
  const slots = new Map(); // what shows under each of the agents' messages, by the message's ID
  let drive = null, followed = false;
  const show = (d) => {
    if (drive && drive.id === d.id && d.version < drive.version) return;
    drive = d;
    const was = atBottom();
    slots.forEach(draw);
    changed();
    keepDown(was);
  };
  const waitingPlan = () => (answers && drive?.plans.find((p) => p.state === "waiting")) || null;
  // draw shows slot's plan as it now is. What the viewer writes in answer stays while the plan waits.
  const draw = (slot) => {
    const plan = drive?.plans.find((p) => p.messageID === slot.message.id);
    const source = plan ? [plan.state, plan.answeredAt, slot.message.deletedAt].join() : "";
    if (slot.source === source) return;
    slot.source = source;
    slot.el.hidden = !plan;
    slot.el.replaceChildren(...(!plan ? [] : plan.state === "waiting" && answers ? answering(slot, plan) : [answerLine(plan)]));
  };
  // send answers slot's plan, which shows as the API then answers it.
  const send = (slot, plan, answer, body) => {
    const buttons = slot.el.querySelectorAll("button");
    buttons.forEach((b) => { b.disabled = true; });
    return api("POST", path + "/plans/" + plan.number + "/" + answer, body).then(show, (err) => {
      buttons.forEach((b) => { b.disabled = false; });
      fail(err, slot.thread);
    });
  };
  // answering is a plan that waits, for a viewer who may answer it: what they write, the answers to its questions or what
  // should change, goes with the button they press. Approve needs no words, and is missing once the plan's message was
  // deleted, since nobody can read what they would approve; Ask for changes needs them, and asks for them.
  const answering = (slot, plan) => {
    const text = mentionMenu(h("textarea", { class: "textarea", maxlength: 20000, placeholder: "Answer its questions, or say what should change", "aria-label": "Your answer to the plan" }));
    takeFiles?.(text, (err) => fail(err, slot.thread));
    const written = () => (text.value.trim() ? { body: text.value } : undefined);
    const asks = () => {
      if (written()) return send(slot, plan, "request-changes", written());
      text.placeholder = "What should change?";
      text.focus();
    };
    return [answerLine(plan), markCode(text), h("div", { class: "plan-answer-actions" },
      slot.message.deletedAt ? null : h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => send(slot, plan, "approve", written()) }, "Approve"),
      h("button", { class: "btn btn-sm", type: "button", onclick: asks }, "Ask for changes"))];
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
  const under = (message, thread) => {
    const slot = slots.get(message.id) || { el: h("div", { class: "plan-answer", hidden: true }), source: "" };
    slots.set(message.id, Object.assign(slot, { message, thread }));
    draw(slot);
    if (!followed) follow();
    return slot.el;
  };
  const waiting = () => { const plan = waitingPlan(); return plan && { ...plan, agent: drive.agent }; };
  const focus = (threadID) => {
    const plan = waitingPlan();
    const text = threadID && plan?.threadID !== threadID ? null : slots.get(plan?.messageID)?.el.querySelector("textarea");
    text?.focus();
    return !!text;
  };
  return { under, waiting, focus };
}

// answerLine is what became of a plan, in a line after its icon: that it waits, or who answered it and when.
export function answerLine(plan) {
  const answered = (words) => [plan.answeredBy ? principal(plan.answeredBy) : "Someone since gone", " " + words + " ",
    h("time", { datetime: plan.answeredAt, title: whenExactly(plan.answeredAt) }, ago(plan.answeredAt))];
  const [glyph, tone, words] = {
    waiting: () => ["hand", "warning", "Plan " + plan.number + " waits for a yes"],
    approved: () => ["badge-check", "success", answered("approved it")],
    changes_asked: () => ["circle-alert", "warning", answered("asked for changes")],
    replaced: () => ["circle-slash", "neutral", "A newer plan took its place"],
    closed: () => ["circle-slash", "neutral", "The agent’s work ended before anyone answered it"],
  }[plan.state]();
  return h("div", { class: "plan-answer-line tone-" + tone }, icon(glyph), h("span", {}, words));
}
