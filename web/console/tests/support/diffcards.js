// The cards of a diff's files, for the tests of what one shows (lib/filechange.js): its lines, its document and the threads on it.
import { api } from "../../public/assets/lib/api.js";
import { revealLinked } from "../../public/assets/lib/diff.js";
import { lineThreads } from "../../public/assets/lib/diffthreads.js";
import { h } from "../../public/assets/lib/dom.js";
import { fileChanges, layoutSwitch } from "../../public/assets/lib/filechange.js";

// diffCards reads the diff at url and draws the card of each of its files, in its order, with the threads of chat, a subject's, if
// any, on its lines. It answers el, which holds the cards after layout, the switch that has them drawn again.
export async function diffCards(url, at, { chat = null } = {}) {
  const [d, threads] = await Promise.all([api("GET", url), chat ? lineThreads(chat) : null]);
  const cards = h("div", { class: "diff-cards" }), changes = fileChanges({ repo: url.split("/").slice(0, 5).join("/"), at, d, threads });
  let drawn = [];
  const draw = () => {
    drawn = d.files.map((_, i) => changes.card(i, { layout: layout.shown() }));
    cards.replaceChildren(...drawn.map(({ el }) => el));
  };
  const layout = layoutSwitch(draw);
  threads?.follow(cards);
  draw();
  if (threads) revealLinked(threads, (el) => drawn.find((card) => card.el === el).showLines());
  return { el: h("div", {}, layout.el, cards), layout: layout.el, cards };
}
