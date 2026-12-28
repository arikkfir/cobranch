// The stand-in for what scrolls the page, for tests of what goes through lib/scroll.js: Node lays nothing out. It is the
// one place where the tests say which element scrolls, as lib/scroll.js is the Console's.
import { setScroller } from "../../public/assets/lib/scroll.js";

// ScrolledPage is a page height pixels tall, which shows in the window from top to bottom. Making one makes it what
// lib/scroll.js scrolls. It scrolls no further than its ends, and tells its listeners only of a scroll that moved it, as
// a browser does.
export class ScrolledPage {
  constructor({ height = 2000, top = 0, bottom = 600 } = {}) {
    Object.assign(this, { scrollHeight: height, clientHeight: bottom - top, scrollTop: 0, scrollBehavior: null, style: {}, listeners: new Set() });
    this.getBoundingClientRect = () => ({ top, bottom, left: 240, right: 1440, height: bottom - top });
    setScroller(this);
  }
  scrollTo({ top, behavior }) {
    const from = this.scrollTop;
    this.scrollTop = Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight));
    this.scrollBehavior = behavior;
    if (this.scrollTop !== from) for (const listener of [...this.listeners]) listener();
  }
  addEventListener(type, listener) { if (type === "scroll") this.listeners.add(listener); }
  removeEventListener(type, listener) { if (type === "scroll") this.listeners.delete(listener); }
}
