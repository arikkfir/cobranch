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
  get id() { return this.getAttribute("id") ?? ""; }
  set id(id) { this.setAttribute("id", id); }
  get href() { return this.getAttribute("href") ?? ""; }
  set href(href) { this.setAttribute("href", href); }
  // classList changes className's names.
  get classList() {
    const names = this.className.split(" ").filter(Boolean);
    const keep = (kept) => { this.className = kept.join(" "); };
    const remove = (...gone) => keep(names.filter((name) => !gone.includes(name)));
    return {
      [Symbol.iterator]: () => names[Symbol.iterator](),
      contains: (name) => names.includes(name),
      add: (...added) => keep([...new Set([...names, ...added])]),
      remove,
      toggle: (name, on = !names.includes(name)) => (on ? keep([...new Set([...names, name])]) : remove(name)),
    };
  }
  get children() { return this.childNodes.filter((node) => node instanceof Element); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get childElementCount() { return this.children.length; }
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
  removeEventListener(type, listener) { this.listeners = this.listeners.filter(([t, l]) => t !== type || l !== listener); }
  // dispatchEvent tells the element's listeners of event, and then those of each element around it if it bubbles.
  dispatchEvent(event) {
    if (!event.target) Object.defineProperty(event, "target", { value: this, configurable: true });
    for (let el = this; el; el = event.bubbles ? el.parentElement : null) {
      for (const [type, listener] of el.listeners) if (type === event.type) listener(Object.defineProperty(event, "currentTarget", { value: el, configurable: true }));
    }
  }
  // click presses the element, which does nothing while it is disabled.
  click() { if (!this.disabled) this.dispatchEvent({ type: "click", bubbles: true }); }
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
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  remove() { if (this.parentElement) this.parentElement.childNodes = this.parentElement.childNodes.filter((node) => node !== this); this.parentElement = null; }
  // matches says whether selector finds the element: by a tag, by classes, by a tag and its classes, or by one of
  // several of those: "form", ".dialog", "p.card-note", "input, select". Each may end in an attribute that the
  // element has: "a[href]". Any other selector finds nothing.
  matches(selector) {
    return selector.split(",").some((one) => {
      const [, names, attribute] = one.trim().match(/^([^[]*)(?:\[([\w-]+)\])?$/) ?? [null, "none"];
      const [tag, ...classes] = names.split(".");
      return (!tag || this.tagName === tag.toUpperCase()) && classes.every((name) => this.className.split(" ").includes(name)) && (!attribute || this.attributes.has(attribute));
    });
  }
  closest(selector) { return this.matches(selector) ? this : this.parentElement && this.parentElement.closest(selector); }
  querySelectorAll(selector) { return this.children.flatMap((el) => [...(el.matches(selector) ? [el] : []), ...el.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  get isConnected() { return document.body.contains(this); }
  get ownerDocument() { return document; }
  focus() { document.activeElement = this; this.dispatchEvent({ type: "focusin", bubbles: true }); }
  getBoundingClientRect() { return { top: 0, right: 0, bottom: 0, left: 0 }; }
  scrollTo() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent({ type: "close" }); }
}

globalThis.document = { head: new Element("head"), body: new Element("body"), documentElement: new Element("html"), styleSheets: [], createElement: (tagName) => new Element(tagName), createElementNS: (namespace, tagName) => new Element(tagName),
  getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {}, activeElement: null };
