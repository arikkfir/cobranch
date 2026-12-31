// The replies of a thread, each under the message it answers, as the thread shows them (lib/chat.js threadBoard, nested).
// It knows neither elements nor the API, so its tests run in Node (web/console/tests/replytree.test.js).

// Replies move in for deepestLevel levels; one deeper stands beside what it answers, and quotes it.
const deepestLevel = 4;
// A thread with more replies than wholeCount shows its latest lastCount until its viewer asks for the rest.
const wholeCount = 5, lastCount = 2;

// replyTree arranges messages, a thread's in the order they were posted, under the first of them: it answers its replies,
// each { m, quoted, replies }, quoted the message it answers, for one too deep to stand under it, and hidden, the
// messages it leaves out. A message answers the one its answeredMessageID names, or else the first. A long thread leaves its
// earlier replies out, but for those that keeps(m) keeps and those that a reply it shows answers; showsAll leaves out none.
export function replyTree([first, ...replies], { keeps = () => false, showsAll = false } = {}) {
  const byID = new Map([first, ...replies].map((m) => [m.id, m]));
  const answeredBy = (m) => byID.get(m.answeredMessageID) ?? first;
  const shown = new Set(showsAll || replies.length <= wholeCount ? replies : []);
  // show adds m to those shown, with every message above it.
  const show = (m) => { for (let at = m; at !== first && !shown.has(at); at = answeredBy(at)) shown.add(at); };
  if (!shown.size) [...replies.filter(keeps), ...replies.slice(-lastCount)].forEach(show);
  const answers = Map.groupBy(replies.filter((m) => shown.has(m)), answeredBy);
  const answersTo = (m) => answers.get(m) ?? [];
  const deeper = (above) => answersTo(above).flatMap((m) => [{ m, quoted: above, replies: [] }, ...deeper(m)]);
  const under = (above, level) => answersTo(above).flatMap((m) => level < deepestLevel ? [{ m, quoted: null, replies: under(m, level + 1) }] : [{ m, quoted: null, replies: [] }, ...deeper(m)]);
  return { replies: first ? under(first, 1) : [], hidden: replies.filter((m) => !shown.has(m)) };
}
