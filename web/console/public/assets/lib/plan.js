// The plan an issue's agent posts in the issue's conversation (Figma "Pattern/Plan", docs/cobranch/designs/issues.mdx,
// "Agents"): under the message that holds it, Approve and Answer or ask for changes while it waits, then who answered it.
// Approving is a press, never a comment's words, and takes the answers to the plan's questions with it. The issue's page
// shows the plan that waits too (lib/plancard.js).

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

// answerPlan sends the API an answer to plan, one of the agent's at drivePath: approve, with what answers its questions if anything
// does, or request-changes with what should change.
// Where something else about the agent's work changed first, which says nothing of the plan, it sends it once more.
export async function answerPlan(drivePath, plan, answer, body) {
  const send = () => api("POST", drivePath + "/plans/" + plan.number + "/" + answer, body);
  return send().catch((err) => (err.code === "drive.changed" ? send() : Promise.reject(err)));
}

// answerWords are the words on the button that opens the form of an answer to a plan, open, or openShort at a phone's foot, and on
// those that send it: approve, with a yes, and ask, as what should change. Once the plan's message was deleted, isGone, nobody can
// read what they would approve, so there is only another plan to ask for.
export const answerWords = (isGone) => (isGone ? { open: "Ask for another plan", openShort: "Ask for another plan", ask: "Ask for another plan" }
  : { open: "Answer or ask for changes", openShort: "Answer or change", approve: "Approve with answers", ask: "Ask for changes" });

// answerField is what the form's words are written in. answerSenders are the buttons that send it, of size, and answerOf is what
// the one that did, by the form's submit event e, sends.
export function answerField(isGone, rows) {
  const asks = isGone ? "What should change?" : "Your answers, or what should change";
  return mentionMenu(textArea({ required: true, maxlength: 20000, rows, placeholder: asks, "aria-label": asks }));
}
export function answerSenders(isGone, size) {
  const { approve, ask } = answerWords(isGone), attrs = { size, type: "submit" };
  return approve ? [primaryButton(approve, { ...attrs, value: "approve" }), secondaryButton(ask, attrs)] : [primaryButton(ask, attrs)];
}
export const answerOf = (e) => (e.submitter.value === "approve" ? "approve" : "request-changes");

// planAnswers follows the work of an issue's agent at the API's path until signal stops it, for the messages of the
// issue's conversation, and answers four functions. under(message, thread) is the element that goes under one of an agent's
// messages, which shows what became of the plan that message holds, if it holds one, and changes as the plan does. waiting() is
// the plan that waits for the viewer's answer, with its agent, or null. open(threadID) opens the form of that answer, for the plan
// that waits in that thread or, without one, in any, and says whether there is one to open. holds(messageID) says whether the agent
// works from what somebody answered a plan with in that message, which nobody changes until its work ends.
// answers is whether the viewer may answer a plan; takeFiles adds a file pasted into what they answer; changed() hears that the work
// changed; fail(err, thread) says why an answer failed; keepWords(text, thread) puts what they wrote in the thread's reply, once
// somebody else answered the plan; and atBottom and keepDown keep a list that scrolls at its newest messages (lib/chat.js).
// Nothing is read until an agent posts.
export function planAnswers(path, { answers, takeFiles, signal, changed = () => {}, fail, atBottom, keepDown, keepWords }) {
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
  // draw shows slot's plan as it now is. What the viewer writes in answer stays while the plan waits, and goes to their reply
  // once somebody else answered it.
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
  // send answers slot's plan with sender, one of its buttons, while the others wait. The plan shows as the API then answers it,
  // or as somebody else answered it before.
  const send = (slot, plan, sender, answer, body) => {
    const others = [...slot.el.querySelectorAll("button")].filter((b) => b !== sender);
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
  // waiting is a plan that waits, for a viewer who may answer it: Approve, and the button that opens the form of their words,
  // whether they answer its questions or say what should change.
  const waiting = (slot, plan) => {
    const isGone = Boolean(slot.message.deletedAt);
    slot.open = () => {
      const written = slot.el.querySelector("form"), form = written ?? answering(slot, plan, isGone, () => form.replaceWith(actions));
      if (!written) actions.replaceWith(form);
      form.querySelector("textarea").focus();
      form.scrollIntoView({ block: "nearest" }); // what sends it too
    };
    const actions = h("div", { class: "plan-answer-actions" },
      isGone ? null : primaryButton("Approve", { size: "xs", onclick: (e) => send(slot, plan, e.currentTarget, "approve") }),
      secondaryButton(answerWords(isGone).open, { size: "xs", onclick: slot.open }));
    return [planAsks(plan, actions, isGone)];
  };
  const answering = (slot, plan, isGone, cancel) => {
    const text = answerField(isGone, 4);
    takeFiles?.(text, (err) => fail(err, slot.thread));
    return h("form", { class: "plan-answer-form", onsubmit: (e) => {
      e.preventDefault();
      send(slot, plan, e.submitter, answerOf(e), { body: text.value });
    } }, markCode(text), h("div", { class: "plan-answer-actions" }, answerSenders(isGone, "xs"), ghostButton("Cancel", { size: "xs", onclick: cancel })));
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
  const slotOf = (plan) => slots.get(plan?.messageID);
  return {
    under,
    waiting: () => {
      const plan = waitingPlan();
      return plan && !slotOf(plan)?.isSending ? { ...plan, agent: drive.agent } : null;
    },
    open: (threadID) => {
      const plan = waitingPlan(), slot = !threadID || plan?.threadID === threadID ? slotOf(plan) : null;
      slot?.open();
      return Boolean(slot);
    },
    holds: (messageID) => Boolean(drive) && drive.state !== "ended" && drive.plans.some((p) => p.replyID === messageID),
  };
}

const waitsWords = (plan, isDeleted) => "Plan " + plan.number + (isDeleted ? " waits, and nobody can read it" : " waits for a yes");

// planAsks is the Notice in which a plan that waits asks whoever may answer it, over answer: its buttons, or the form of
// their words. isDeleted is whether its message is gone.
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
