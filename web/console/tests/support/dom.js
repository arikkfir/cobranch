// The stand-in for the page's elements that the tests share: as much of the DOM as lib/dom.js and the builders of lib/ui/
// use. It puts its document in globalThis as it loads, so a test imports it before the Console's modules.

const escaped = (text) => String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", hidden: false, innerMarkup: "", childNodes: [], attributes: new Map(), listeners: [] });
    this.style = { setProperty() {} };
  }
  get children() { return this.childNodes.filter((node) => node instanceof Element); }
  // Markup set as text stays text, read back before the nodes appended after it.
  get innerHTML() { return this.innerMarkup + this.childNodes.map((node) => (node instanceof Element ? node.outerHTML : escaped(node))).join(""); }
  set innerHTML(markup) { Object.assign(this, { innerMarkup: markup, childNodes: [] }); }
  // outerHTML is the element as the browser writes it, but for its style: its class first, then its other attributes in
  // the order they were set, so that a test compares the whole of what a builder drew.
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    const attributes = [...(this.className ? [["class", this.className]] : []), ...this.attributes].map(([name, value]) => ` ${name}="${escaped(value)}"`);
    return `<${tag}${attributes.join("")}${this.hidden ? " hidden" : ""}>${this.innerHTML}</${tag}>`;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  addEventListener(type, listener) { this.listeners.push([type, listener]); }
  dispatchEvent(event) { for (const [type, listener] of this.listeners) if (type === event.type) listener(event); }
  append(...nodes) { this.childNodes.push(...nodes); }
  replaceChildren(...nodes) { Object.assign(this, { innerMarkup: "", childNodes: nodes }); }
}

globalThis.document = { head: new Element("head"), createElement: (tagName) => new Element(tagName), getElementById: () => null };
