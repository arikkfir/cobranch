// The stand-in for the document that scrolls the page, for tests of what goes through lib/scroll.js: Node lays nothing
// out. It is the one place where the tests say what scrolls the page, as lib/scroll.js is the Console's.

// ScrolledPage is a page height pixels tall in a window windowHeight pixels high. Making one makes the test's document,
// with the root element it has, scroll as that page does: no further than its ends, telling its listeners only of a
// scroll that moved it, as a browser does. A test whose document has nothing to listen with hears of none.
export class ScrolledPage {
  constructor({ height = 2000, windowHeight = 600 } = {}) {
    Object.assign(this, { scrollHeight: height, scrollTop: 0, style: {} });
    globalThis.window ??= globalThis;
    window.innerHeight = windowHeight;
    globalThis.document ??= {};
    const root = document.documentElement ??= {};
    for (const name of ["scrollHeight", "scrollTop", "style", "offsetHeight"]) Object.defineProperty(root, name, { get: () => this[name], configurable: true });
    root.scrollTo = (to) => this.scrollTo(to);
  }
  scrollTo({ top }) {
    const from = this.scrollTop;
    this.scrollTop = Math.max(0, Math.min(top, this.scrollHeight - window.innerHeight));
    if (this.scrollTop !== from) document.dispatchEvent?.(new Event("scroll"));
  }
}
