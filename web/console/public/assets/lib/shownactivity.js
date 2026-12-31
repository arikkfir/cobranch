// The activities that the page on screen shows (lib/activity.js): where a link on the page to a message or a thread leads.
//
// It imports nothing, so its tests run in Node (web/console/tests/shownactivity.test.js).

let activities = []; // { el, open, stop }, the one shown last at the end (hasActivity)

// hasActivity says that the page shows an activity, whose element is el: a link on the page to a message or a thread then leads
// there, and open shows it as the address names it. One that goes on from a page to the next, as a branch's does between its
// stops, gives stop, which ends it once it was on a page and the page that shows has it no more.
export function hasActivity(activity) {
  activities = [...activities.filter(({ el, stop }) => el !== activity.el && (el.isConnected || stop)), activity];
}
// keepActivity says that the page being left shows the activity of el, which the next one may take.
export const keepActivity = (el) => activities.filter((activity) => activity.el === el).forEach((activity) => { activity.wasShown = true; });
// stopGoneActivities ends those that a page had and the page that shows now doesn't.
export function stopGoneActivities() {
  const isGone = ({ el, stop, wasShown }) => Boolean(stop && wasShown && !el.isConnected);
  activities.filter(isGone).forEach(({ stop }) => stop());
  activities = activities.filter((activity) => !isGone(activity));
}

// openActivity shows the page's activity at the thread or the message that the address names, and answers whether the page
// shows one.
export function openActivity() {
  const activity = activities.findLast(({ el }) => el.isConnected && !el.closest("[hidden]"));
  activity?.open();
  return Boolean(activity);
}
