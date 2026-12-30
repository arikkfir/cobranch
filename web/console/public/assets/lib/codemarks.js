import { codeSpans } from "./codespans.js";
import { h } from "./dom.js";

// The styles a textarea's backdrop copies from it, so that its text lies exactly under the textarea's own.
const copied = ["boxSizing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth",
  "borderBottomWidth", "borderLeftWidth", "borderStyle", "borderRadius", "fontFamily", "fontSize", "fontWeight", "fontStyle",
  "fontVariantLigatures", "letterSpacing", "lineHeight", "textIndent", "tabSize", "wordSpacing", "textTransform"];

// drawMarks draws the marks of the text boxes that are on the page: it reads them all, then writes them all, since a read
// after a write makes the browser work out the whole page's styles again, for each box.
function drawMarks(boxes) {
  const placed = boxes.filter((box) => box.isPlaced());
  for (const step of ["read", "write", "scroll"]) for (const box of placed) box[step]();
}

// waiting holds the text boxes whose marks the next frame draws.
const waiting = new Set();

function drawWaiting() {
  const boxes = [...waiting];
  waiting.clear();
  drawMarks(boxes);
}

// markCode puts inline code on Figma's Inline code background (bg/sunken, or bg/surface where the box is itself filled with bg/sunken) in a Markdown text box as it is typed, and
// answers the element to place where the textarea would go, with the textarea in it. A textarea draws its value in one
// style, so the marks are a backdrop beneath it: the same text, in the same box, transparent but for each span's
// background, under the textarea, whose own background moves to the box of both (components.css). The backdrop follows what is typed and
// where the textarea scrolls, and leaves out the width of the textarea's scrollbar, so lines wrap where the textarea's
// do. Every Markdown text box uses it: the chat's composer, replies and edits, comments on lines, reviews and issues.
export function markCode(text) {
  const marks = h("div", { class: "code-marks", "aria-hidden": "true" });
  const box = h("div", { class: "code-marks-box" }, marks, text);
  let styled = false, copies = [], right, height;
  const textBox = {
    isPlaced: () => text.isConnected,
    read() {
      const style = getComputedStyle(text);
      if (!styled) copies = copied.map((k) => [k, style[k]]);
      // The scrollbar's width alone, since the text's own may hold a fraction of a pixel, which these round.
      right = text.offsetWidth - text.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth) + "px";
      height = text.offsetHeight + "px";
    },
    write() {
      if (!styled) {
        for (const [k, value] of copies) marks.style[k] = value;
        text.classList.add("code-marks-text");
        styled = true;
      }
      marks.style.right = right;
      marks.style.height = height;
      const value = text.value, nodes = [];
      let at = 0;
      for (const [start, end] of codeSpans(value)) {
        nodes.push(value.slice(at, start), h("mark", { class: "code-marks-span" }, value.slice(start, end)));
        at = end;
      }
      // A last line that is empty still takes its height in the textarea.
      nodes.push(value.slice(at) + "\u200b");
      marks.replaceChildren(...nodes);
    },
    scroll() {
      marks.scrollTop = text.scrollTop;
      marks.scrollLeft = text.scrollLeft;
    },
  };
  const draw = () => drawMarks([textBox]);
  const later = () => {
    waiting.add(textBox);
    if (waiting.size === 1) requestAnimationFrame(drawWaiting);
  };
  text.addEventListener("input", draw);
  text.addEventListener("focus", draw);
  text.addEventListener("scroll", textBox.scroll);
  // A value set by code, such as a composer clearing what it sent or writing an agent's name after @, fires no input:
  // draw after it too.
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  Object.defineProperty(text, "value", { configurable: true, get() { return value.get.call(this); }, set(v) { value.set.call(this, v); draw(); } });
  text.setRangeText = (...args) => { HTMLTextAreaElement.prototype.setRangeText.apply(text, args); draw(); };
  if (typeof ResizeObserver === "function") new ResizeObserver(later).observe(text);
  later();
  return box;
}
