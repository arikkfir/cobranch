// A plan that waits for a yes, on the page of the issue that it is for (Figma "What a plan shows", docs/cobranch/designs/issues.mdx,
// "Agents"): the plan as its agent wrote it, and Approve and Ask for changes for whoever may answer it. The same plan is answered
// under its message in the comments (lib/plan.js), and an answer in one place shows in the other as each follows the agent's work.

import { directsAgents, takeButton } from "./agentatwork.js";
import { api } from "./api.js";
import { messageNodes } from "./chat.js";
import { markCode } from "./codemarks.js";
import { openMessage } from "./conversationhost.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { atWhen, capitalized } from "./format.js";
import { pause, readTagged } from "./live.js";
import { mentionMenu } from "./mentionmenu.js";
import { answerPlan } from "./plan.js";
import { answeredFirst, answeredMeanwhile, askedFor, refusedSays, waitingPlan } from "./sentences/journey.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, noticeWith } from "./ui/containers.js";
import { messageBody } from "./ui/conversation.js";
import { textArea } from "./ui/forms.js";
import { statusIcon } from "./ui/status.js";

// requestNotice is what somebody asked to change in plan, and who and when.
export const requestNotice = (plan) => noticeWith({ tone: "neutral", lead: null, title: askedFor(plan), text: h("span", { class: "issue-request" }, plan.request ?? "") });

const changesField = () => mentionMenu(textArea({ required: true, maxlength: 20000, rows: 3, placeholder: "What should change?", "aria-label": "What should change?" }));

// planCard is the card of the plan of drive that waits, whose message the viewer may read, or null once it was deleted: els, and
// actions, its answers for a phone's foot, where the card has none. kept.check hears that the issue changed: a plan that somebody
// answered while the viewer wrote what should change says so, and keeps their words. onClose is for a card that opened under the issue's
// row on its epic's page (lib/epicplans.js): it names the issue, closes, and asks what should change in a dialog, since the row may be
// drawn again meanwhile.
export function planCard(page, drive, message, kept, { onClose = null } = {}) {
  const { org, issue, path, refresh } = page, plan = waitingPlan(drive), name = drive.agent.displayName, before = drive.plans.findLast(({ state }) => state === "changes_asked");
  const directs = directsAgents(page.can), isGone = !plan.body, refused = h("div", { hidden: true }), answers = h("div", { class: "plan-card-answers" });
  const foot = h("p", { class: "issue-journey-foot" });
  // text is where the viewer writes what should change, once they do, and phoneWays the answers at a phone's foot.
  let text = null, phoneWays = null, isSending = false;

  const refuse = (err) => {
    const said = refusedSays(name, err, Boolean(text));
    refused.hidden = false;
    refused.replaceChildren(noticeWith({ tone: "danger", ...said }));
    if (err.code !== "drive.assigner_gone") return;
    const take = (size) => takeButton(org, issue, name, refresh, { buildOf: primaryButton, size });
    phoneWays.splice(0).forEach((way, i) => (i ? way.remove() : way.replaceWith(take("l"))));
    show([take("m")], "Then give it to " + name + " again. It starts over with a plan.");
  };
  // send sends an answer. One that came after somebody else's says who was first.
  const send = (answer, body) => {
    isSending = true;
    return answerPlan(path + "/drive", plan, answer, body).then(() => {
      text = null;
      return refresh();
    }, async (err) => {
      isSending = false;
      if (!["plan.answered", "drive.ended"].includes(err.code)) throw err;
      if (!await answeredBefore()) refresh();
    });
  };
  // answerWith sends an answer from button.
  const answerWith = (button, answer, body) => {
    const others = [...el.querySelectorAll("button")].filter((b) => b !== button);
    showBusy(button);
    others.forEach((b) => { b.disabled = true; });
    return send(answer, body).catch((err) => {
      showReady(button);
      others.forEach((b) => { b.disabled = false; });
      refuse(err);
    });
  };
  // answeredBefore says who answered the plan before the viewer did, from the work as read or as it is now: over the page, or over
  // what they wrote. It answers whether anything was to be said.
  const answeredBefore = async (read) => {
    const now = read ?? await api("GET", path + "/drive"), its = now.plans.find(({ number }) => number === plan.number);
    if (!its || its.state === "waiting") return false;
    if (text?.value.trim()) {
      phoneWays.forEach((way) => { way.disabled = true; });
      el.replaceWith(wroteCard(page, now, its, text.value));
    } else if (its.state === "approved") return false;
    else await refresh(answeredFirst(now, its));
    return true;
  };
  const show = (actions, words) => {
    answers.replaceChildren(...actions);
    foot.replaceChildren(words);
  };
  const closes = onClose && ghostButton("Close", { size: "l", onclick: onClose });
  const askWord = isGone ? "Ask for another plan" : "Ask for changes";
  const askHere = () => {
    text = changesField();
    const send = primaryButton(askWord, { size: "m", type: "submit" });
    show([h("form", { class: "plan-card-form", onsubmit: (e) => {
      e.preventDefault();
      answerWith(send, "request-changes", { body: text.value });
    } }, markCode(text), h("div", { class: "issue-journey-actions" }, send, ghostButton("Cancel", { size: "m", onclick: () => { text = null; ways(); } })))],
    "Your words are a reply under the plan. " + name + " answers with plan " + (plan.number + 1) + ", and still pushes nothing before a yes.");
    text.focus();
  };
  // On a phone, and over an epic, a sheet asks, over the card: what the card then says, it says under the sheet.
  const askInSheet = () => {
    const field = changesField();
    openDialog({ title: "What should change?", action: askWord, body: [markCode(field), h("p", { class: "issue-journey-foot" }, "Your words are a reply under the plan. " + name + " answers with plan " + (plan.number + 1) + ".")],
      submit: () => {
        text = field;
        return send("request-changes", { body: field.value }).catch((err) => {
          text = null;
          if (err.code !== "drive.assigner_gone") throw err;
          refuse(err);
        });
      } });
  };
  const waysOf = (size, ask) => [isGone ? null : primaryButton("Approve", { size, glyph: "check", onclick: (e) => answerWith(e.currentTarget, "approve") }),
    (isGone ? primaryButton : secondaryButton)(askWord, { size, onclick: ask })].filter(Boolean);
  const ways = () => show(!directs ? [closes].filter(Boolean) : [h("div", { class: "issue-journey-actions" }, waysOf(onClose ? "l" : "m", onClose ? askInSheet : askHere), onClose || isGone ? null : h("span", { class: "plan-card-stuck" }, "Plan " + plan.number + " waits for a yes"), closes)],
    onClose ? "" : !directs ? "Whoever may give agents work here can say yes, or ask for changes." : drive.pausedAt ? name + " starts on it once someone resumes it." : isGone ? name + " pushes nothing before a yes." : "The plan binds it. For anything else it posts a new version, and waits again.");

  const el = card({ large: true, class: "plan-card" + (onClose ? " plan-card-opened" : ""), lead: statusIcon(directs ? "warning" : "neutral", "hand"), title: (onClose ? name + "\u2019s plan " + plan.number + " for " + issue.identifier : "Plan " + plan.number) + (isGone ? " waits, and nobody can read it" : " waits for a yes"),
    meta: onClose ? capitalized(atWhen(plan.postedAt)) : h("span", {}, h("span", { class: "plan-card-by" }, "By " + name + ", "), atWhen(plan.postedAt)), actions: onClose || isGone ? null : link("Open it in the comments", "#message-" + plan.messageID, { onclick: (e) => { e.preventDefault(); openMessage(plan.messageID); } }) },
  cardBody([refused, before && before.number < plan.number ? requestNotice(before) : null,
    isGone ? h("p", { class: "issue-journey-says" }, "Its message was deleted, so there is nothing to say yes to. Ask for another plan, and say what it should hold.") : messageBody(message?.html ? messageNodes(message.html) : plan.body, { plain: !message?.html, class: "issue-journey-reading" }),
    answers, foot].filter(Boolean), { class: "issue-journey" }));
  ways();
  // The answers say which plan they are for only while they stand at the window's foot, over a plan that goes on beneath it.
  const seen = new IntersectionObserver(([entry]) => {
    if (!el.isConnected) return seen.disconnect();
    answers.classList.toggle("plan-card-answers-stuck", !entry.isIntersecting && entry.boundingClientRect.top > 0);
  });
  seen.observe(foot);
  // The page waits for the viewer to finish before it draws itself again, so while they write the card follows the plan itself. While
  // their own answer is sent, what the plan became may be that answer.
  kept.check = async () => {
    let tag = null, delay = 1000;
    while (el.isConnected && text?.value.trim()) {
      try {
        const answer = await readTagged(path + "/drive", tag, tag ? 15 : 0);
        if (isSending) {
          delay = await pause(delay);
          continue;
        }
        if (answer && el.isConnected && await answeredBefore(answer.data)) return;
        tag = answer?.tag ?? tag;
        delay = 1000;
      } catch {
        delay = await pause(delay);
      }
    }
  };
  phoneWays = directs ? waysOf("l", askInSheet) : null;
  return { els: [el], actions: phoneWays && [...phoneWays] };
}

// wroteCard is what became of plan while the viewer wrote what should change in it, with their words, to post as a comment under
// the plan or let go.
function wroteCard({ path, refresh }, drive, plan, words) {
  const { title, text: says } = answeredMeanwhile(drive, plan), text = textArea({ required: true, maxlength: 20000, rows: 3, "aria-label": "What you wrote" });
  text.value = words;
  const refused = h("div", { hidden: true }), post = primaryButton("Post it as a comment", { size: "m", type: "submit" });
  return card({ large: true, lead: statusIcon(...(plan.state === "approved" ? ["success", "circle-check"] : ["warning", "hand"])), title, meta: plan.answeredAt ? capitalized(atWhen(plan.answeredAt)) : null, onsubmit: (e) => {
    e.preventDefault();
    showBusy(post);
    api("POST", path + "/chat/threads/" + plan.threadID + "/messages", { body: text.value }).then(() => refresh()).catch((err) => {
      showReady(post);
      refused.hidden = false;
      refused.replaceChildren(noticeWith({ tone: "danger", title: "It wasn\u2019t posted", text: err.message }));
    });
  } }, cardBody([h("p", { class: "issue-journey-says" }, says), refused, markCode(text), h("div", { class: "issue-journey-actions" }, post, ghostButton("Let it go", { size: "m", onclick: () => refresh() })),
    h("p", { class: "issue-journey-foot" }, "A comment alone doesn\u2019t change what " + drive.agent.displayName + " does. To stop it, press Pause.")], { class: "issue-journey" }));
}
