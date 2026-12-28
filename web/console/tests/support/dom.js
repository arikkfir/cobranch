// The stand-in for the page's elements that the tests share: as much of the DOM as lib/dom.js, the builders of lib/ui/
// and a dialog use. It puts its document in globalThis as it loads, so a test imports it before the Console's modules.

const escaped = (text) => String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", hidden: false, disabled: false, innerMarkup: "", childNodes: [], parentElement: null, attributes: new Map(), listeners: [], dataset: {} });
    if (tagName === "input") this.value = "";
    const properties = new Map();
    this.style = { setProperty: (name, value) => properties.set(name, value), getPropertyValue: (name) => properties.get(name) ?? "" };
  }
  // className is text whatever it is set to, as a browser has it: null reads "null".
  get className() { return this.classNames; }
  set className(names) { this.classNames = String(names); }
  // classList changes className's names.
  get classList() {
    const names = this.className.split(" ").filter(Boolean);
    const keep = (kept) => { this.className = kept.join(" "); };
    const remove = (...gone) => keep(names.filter((name) => !gone.includes(name)));
    return {
      [Symbol.iterator]: () => names[Symbol.iterator](),
      contains: (name) => names.includes(name),
      add: (...more) => keep([...new Set([...names, ...more])]),
      remove,
      toggle: (name, on = !names.includes(name)) => (on ? keep([...new Set([...names, name])]) : remove(name)),
    };
  }
  get children() { return this.childNodes.filter((node) => node instanceof Element); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get textContent() { return this.childNodes.map((node) => (node instanceof Element ? node.textContent : String(node))).join(""); }
  set textContent(text) { this.replaceChildren(...(text === "" ? [] : [text])); }
  // Markup set as text stays text, read back before the nodes appended after it.
  get innerHTML() { return this.innerMarkup + this.childNodes.map((node) => (node instanceof Element ? node.outerHTML : escaped(node))).join(""); }
  set innerHTML(markup) { this.replaceChildren(); this.innerMarkup = markup; }
  // outerHTML is the element as the browser writes it, but for its style: its class first, then its other attributes in
  // the order they were set, so that a test compares the whole of what a builder drew.
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    const attributes = [...(this.className ? [["class", this.className]] : []), ...this.attributes].map(([name, value]) => ` ${name}="${escaped(value)}"`);
    return `<${tag}${attributes.join("")}${this.disabled ? " disabled" : ""}${this.hidden ? " hidden" : ""}>${this.innerHTML}</${tag}>`;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === "value") this.value = String(value); }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, listener) { this.listeners.push([type, listener]); }
  dispatchEvent(event) { for (const [type, listener] of this.listeners) if (type === event.type) listener(Object.assign(event, { currentTarget: this })); }
  // click presses the element, which does nothing while it is disabled.
  click() { if (!this.disabled) this.dispatchEvent({ type: "click" }); }
  append(...nodes) { for (const node of nodes) { if (node instanceof Element) { node.remove(); node.parentElement = this; } this.childNodes.push(node); } }
  before(...nodes) { this.replaceWith(...nodes, this); }
  after(...nodes) { this.replaceWith(this, ...nodes); }
  replaceWith(...nodes) {
    const { parentElement } = this;
    this.parentElement = null;
    parentElement?.replaceChildren(...parentElement.childNodes.flatMap((node) => (node === this ? nodes : [node])));
  }
  prepend(...nodes) { const after = this.childNodes; this.childNodes = []; this.append(...nodes, ...after); }
  replaceChildren(...nodes) { Object.assign(this, { innerMarkup: "", childNodes: [] }); this.append(...nodes); }
  remove() { if (this.parentElement) this.parentElement.childNodes = this.parentElement.childNodes.filter((node) => node !== this); this.parentElement = null; }
  // querySelectorAll finds elements by a tag, by classes, or by a tag and its classes: "form", ".dialog", "p.card-note".
  // Either may end in an attribute that the element has, "a[href]", and a comma parts selectors of which one is enough.
  querySelectorAll(selector) {
    const parts = selector.split(",").map((part) => {
      const [, names, attribute] = part.trim().match(/^([^[]*)(?:\[([\w-]+)\])?$/);
      const [tag, ...classes] = names.split(".");
      return (el) => (!tag || el.tagName === tag.toUpperCase()) && classes.every((name) => el.className.split(" ").includes(name)) && (!attribute || el.attributes.has(attribute));
    });
    const matches = (el) => parts.some((part) => part(el));
    return this.children.flatMap((el) => [...(matches(el) ? [el] : []), ...el.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  focus() {
    document.activeElement = this;
    for (let el = this; el; el = el.parentElement) el.dispatchEvent({ type: "focusin", target: this });
  }
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent({ type: "close" }); }
}

globalThis.document = { head: new Element("head"), body: new Element("body"), documentElement: new Element("html"), styleSheets: [], createElement: (tagName) => new Element(tagName),
  getElementById: () => null, querySelector: () => null, addEventListener() {} };
