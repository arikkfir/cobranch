// The plan an issue's agent posts in the issue's conversation (Figma "Pattern/Plan", docs/cobranch/designs/issues.mdx,
// "Agents"): under the message that holds it, Approve and Ask for changes while it waits, then who answered it. Approving
// is one press, never a comment's words. The issue's page shows the plan that waits too (lib/plancard.js).

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { ago, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { pause, readTagged, untilShown } from "./live.js";
import { mentionMenu } from "./mentionmenu.js";
import { principalParts } from "./principal.js";
import { ghostButton, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";
import { textArea } from "./ui/forms.js";

// answerPlan sends the API an answer to plan, one of the agent's at drivePath: approve, or request-changes with what should change.
// Where something else about the agent's work changed first, which says nothing of the plan, it sends it once more.
export async function answerPlan(drivePath, plan, answer, body) {
  const send = () => api("POST", drivePath + "/plans/" + plan.number + "/" + answer, body);
  return send().catch((err) => (err.code === "drive.changed" ? send() : Promise.reject(err)));
}

// planAnswers follows the work of an issue's agent at the API's path until signal stops it, for the messages of the
// issue's conversation: it answers of(message, thread), the element that goes under one of an agent's messages, which
// shows what became of the plan that message holds, if it holds one, and changes as the plan does. answers is whether the viewer
// may answer a plan; takeFiles adds a file pasted into what they ask for; fail(err, thread) says why an answer failed; keepWords(text,
// thread) puts what they wrote in the thread's reply, once somebody else answered the plan; and atBottom and keepDown keep a list that scrolls at its newest messages (lib/chat.js).
// Nothing is read until an agent posts.
export function planAnswers(path, { answers, takeFiles, signal, fail, atBottom, keepDown, keepWords }) {
  const slots = new Map(); // what shows under each of the agents' messages, by the message's ID
  let drive = null, followed = false;
  const show = (d) => {
    if (drive && drive.id === d.id && d.version < drive.version) return;
    drive = d;
    const was = atBottom();
    slots.forEach(draw);
    keepDown(was);
  };
  // draw shows slot's plan as it now is. What the viewer writes to ask for changes stays while the plan waits, and goes to
  // their reply once somebody else answered it.
  const draw = (slot) => {
    const plan = drive?.plans.find((p) => p.messageID === slot.message.id), isHeld = Boolean(drive?.pausedAt) && plan === drive.plans.at(-1);
    const source = plan ? [plan.state, plan.answeredAt, slot.message.deletedAt, isHeld && plan.state === "approved"].join() : "";
    if (slot.source === source) return;
    slot.source = source;
    const words = slot.isSending || !plan || plan.state === "waiting" ? "" : slot.el.querySelector("textarea")?.value.trim();
    slot.el.hidden = !plan;
    slot.el.replaceChildren(...(!plan ? [] : plan.state === "waiting" && answers ? waiting(slot, plan) : [planNotice(plan, { agent: drive.agent, isDeleted: Boolean(slot.message.deletedAt), isHeld })]),
      ...(words ? [h("p", { class: "plan-answer-kept" }, "What you wrote waits in your reply")] : []));
    if (words) keepWords(words, slot.thread);
  };
  // send answers slot's plan, which shows as the API then answers it, or as somebody else answered it before.
  const send = (slot, plan, answer, body) => {
    // The first button sends it; the others wait.
    const [sender, ...others] = slot.el.querySelectorAll("button");
    showBusy(sender);
    others.forEach((b) => { b.disabled = true; });
    slot.isSending = true;
    return answerPlan(path, plan, answer, body).then(show).catch(async (err) => {
      slot.isSending = false;
      showReady(sender);
      others.forEach((b) => { b.disabled = false; });
      if (err.code === "plan.answered") return show(await api("GET", path));
      throw err;
    }).catch((err) => fail(err, slot.thread)).finally(() => { slot.isSending = false; });
  };
  // waiting is a plan that waits, for a viewer who may answer it: Approve and Ask for changes, which opens what to ask for. Once
  // its message was deleted, so nobody can read what they would approve, there is only another plan to ask for.
  const waiting = (slot, plan) => {
    const isDeleted = Boolean(slot.message.deletedAt);
    const actions = h("div", { class: "plan-answer-actions" },
      isDeleted ? null : primaryButton("Approve", { size: "xs", onclick: () => send(slot, plan, "approve") }),
      secondaryButton(isDeleted ? "Ask for another plan" : "Ask for changes", { size: "xs", onclick: () => {
        const form = asking(slot, plan, () => form.replaceWith(actions));
        actions.replaceWith(form);
        form.querySelector("textarea").focus();
      } }));
    return [planAsks(plan, actions, isDeleted)];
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

const waitsWords = (plan, isDeleted) => "Plan " + plan.number + (isDeleted ? " waits, and nobody can read it" : " waits for a yes");

// planAsks is the Notice in which a plan that waits asks whoever may answer it, over answer: its buttons, or the form of
// what should change. isDeleted is whether its message is gone.
export const planAsks = (plan, answer, isDeleted = false) => noticeWith({ tone: "warning", lead: icon("hand"), title: waitsWords(plan, isDeleted), beneath: answer });

// planNotice is the Notice of what became of a plan of agent's: that it waits, for whoever may not answer it, or who answered it
// and when, and, isHeld, that its work starts once the agent, paused, is resumed.
export function planNotice(plan, { agent, isDeleted = false, isHeld = false } = {}) {
  const answered = (words) => h("span", {}, plan.answeredBy ? principalParts(plan.answeredBy).name : "Someone since gone", " " + words + " ",
    h("time", { datetime: plan.answeredAt, title: whenExactly(plan.answeredAt) }, ago(plan.answeredAt)));
  const [glyph, tone, title] = {
    waiting: () => ["hand", "warning", waitsWords(plan, isDeleted)],
    approved: () => ["circle-check", "success", answered("approved it")],
    changes_asked: () => ["hand", "neutral", answered("asked for changes")],
    replaced: () => ["circle-slash", "neutral", "A newer plan took its place"],
    closed: () => ["circle-slash", "neutral", "The agent\u2019s work ended before anyone answered it"],
  }[plan.state]();
  return noticeWith({ tone, lead: icon(glyph), title, text: isHeld && plan.state === "approved" ? "Its work starts once someone resumes " + (agent?.displayName ?? "its agent") + "." : null });
}
