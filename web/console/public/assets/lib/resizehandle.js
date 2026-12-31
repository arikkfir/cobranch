// The handle between two parts side by side (Resize handle), which its viewer drags to give one more room, such as the
// Files card beside a diff.

import { keptText } from "./choice.js";
import { h } from "./dom.js";

// filesWidthKey is where this browser keeps how wide its viewer made the list of a change's files, on every branch, in
// pixels: "" while they left it as it was.
const filesWidthKey = "cobranch.diff.files-width";

// filesMinWidth is the least width of a list of a change's files, in pixels.
const filesMinWidth = 240;

// arrowStep is how far one press of an arrow moves the handle, in pixels.
const arrowStep = 16;

// resizeHandle is the handle that sets the width of the part before it, named label for assistive technology. range()
// answers that part's least, greatest and current width in pixels ({ min, max, width }); resize(width) shows it at a
// width within them, kept(width) keeps the one its viewer settled on, and reset() goes back to the width it had at
// first. A drag, the arrows, Home and End move it, and a double click resets it.
export function resizeHandle(label, { range, resize, kept, reset }) {
  let drag = null;
  // describe tells assistive technology where the handle is. It can only be measured once the page shows it.
  const describe = () => {
    const { min, max, width } = range();
    for (const [name, value] of [["min", min], ["max", max], ["now", width]]) handle.setAttribute("aria-value" + name, String(Math.round(value)));
  };
  const move = (to) => {
    const { min, max } = range();
    const width = Math.round(Math.max(min, Math.min(max, to)));
    resize(width);
    describe();
    return width;
  };
  const drop = () => {
    if (!drag) return;
    if (drag.width !== null) kept(drag.width);
    drag = null;
    handle.classList.remove("resize-handle-dragged");
  };
  const handle = h("div", { class: "resize-handle", role: "separator", tabindex: "0", title: "Drag to resize", "aria-orientation": "vertical", "aria-label": label,
    onfocus: describe,
    onpointerdown: (e) => {
      if (e.button !== 0) return;
      // The handle hears the whole drag, over a rendered document's frame too.
      handle.setPointerCapture(e.pointerId);
      drag = { from: e.clientX - range().width, width: null };
      handle.classList.add("resize-handle-dragged");
    },
    onpointermove: (e) => {
      if (drag) drag.width = move(e.clientX - drag.from);
    },
    onlostpointercapture: drop,
    ondblclick: () => { reset(); describe(); },
    onkeydown: (e) => {
      const { min, max, width } = range();
      const to = { ArrowLeft: width - arrowStep, ArrowRight: width + arrowStep, Home: min, End: max }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      kept(move(to));
    } }, h("span", { class: "resize-handle-grip" }));
  return handle;
}

// filesWidthHandle is the handle that sets how wide list, the files of a change, is beside the change itself, up to
// maxWidth(). This browser keeps the width, which show(width) shows: null for the one that list has at first.
export function filesWidthHandle(list, { maxWidth, show }) {
  const width = keptText(filesWidthKey);
  show(Number.parseInt(width.value(), 10) || null);
  return resizeHandle("Width of Files", {
    range: () => ({ min: filesMinWidth, max: maxWidth(), width: list.getBoundingClientRect().width }),
    resize: show, kept: (to) => width.set(String(to)), reset: () => { width.set(""); show(null); },
  });
}
