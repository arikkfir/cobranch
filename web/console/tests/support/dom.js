// The stand-in for the page's elements that the tests share: as much of the DOM as lib/dom.js, the builders of lib/ui/
// and what opens over a page use. It puts its document and its window in globalThis as it loads, so a test imports it
// before the Console's modules.
import { split } from "./stylesheet.js";

const escaped = (text) => String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

// The parts of a selector of one element: its tag, its id and its classes, attributes, with what each starts with or is,
// the selectors that :is() lists or :not() rules out, and the states an element has here.
const selectorPart = /^[a-z][\w-]*|[#.][\w-]+|\[([\w-]+)(?:(\^?)="?([^"\]]*)"?)?\]|:(is|not)\(((?:[^()]|\([^()]*\))*)\)|:[\w-]+/gi;
const states = { ":enabled": (el) => !el.disabled, ":disabled": (el) => el.disabled, ":checked": (el) => el.checked, ":focus-visible": (el) => document.activeElement === el };

// isOne says whether selector, of one element, finds el: "form", ".dialog", "p.card-note", 'a[href]:not([hidden])'.
function isOne(el, selector) {
  const parts = [...selector.matchAll(selectorPart)];
  return parts.length > 0 && parts.every(([part, attribute, starts, value, pick, listed]) =>
    attribute ? el.hasAttribute(attribute) && (value === undefined || (starts ? el.getAttribute(attribute).startsWith(value) : el.getAttribute(attribute) === value))
      : pick ? el.matches(listed) === (pick === "is")
        : part[0] === "." ? el.classList.contains(part.slice(1)) : part[0] === "#" ? el.id === part.slice(1) : part[0] === ":" ? Boolean(states[part]?.(el)) : el.tagName === part.toUpperCase());
}

// isIn says whether the last of selectors finds el, and those before it the elements around it, each in the one before
// it, or right in it after a ">".
function isIn(el, selectors) {
  const within = selectors.slice(0, -1), isRight = within.at(-1) === ">";
  if (!isOne(el, selectors.at(-1))) return false;
  if (!within.length) return true;
  for (let around = el.parentElement; around; around = isRight ? null : around.parentElement) if (isIn(around, isRight ? within.slice(0, -1) : within)) return true;
  return false;
}

// tell tells the listeners of event that target and each of around, the nearest first, have: those that listen ahead of
// it (capture) from the outermost in, then target's own, and those around it if the event bubbles, until one stops it,
// for the listeners of the same element too when it does so at once.
function tell(event, target, around) {
  if (!event.target) Object.defineProperty(event, "target", { value: target, configurable: true });
  let isStoppedAtOnce = false;
  event.stopPropagation ??= () => { event.cancelBubble = true; };
  event.stopImmediatePropagation = () => { event.cancelBubble = isStoppedAtOnce = true; };
  event.preventDefault ??= () => { event.defaultPrevented = true; };
  const heard = (el, ahead) => {
    if (event.cancelBubble) return;
    Object.defineProperty(event, "currentTarget", { value: el, configurable: true });
    for (const one of [...el.listeners]) if (!isStoppedAtOnce && one.type === event.type && ahead.includes(one.capture) && el.listeners.includes(one)) one.listener.call(el, event);
  };
  for (const el of around.toReversed()) heard(el, [true]);
  heard(target, [true, false]);
  if (event.bubbles) for (const el of around) heard(el, [false]);
}

// Listening is what an element, the document and the window have of an EventTarget.
class Listening {
  listeners = [];
  addEventListener(type, listener, options = false) {
    const capture = options === true || Boolean(options.capture);
    this.listeners.push({ type, listener, capture });
    options.signal?.addEventListener("abort", () => this.removeEventListener(type, listener, capture));
  }
  removeEventListener(type, listener, options = false) {
    const capture = options === true || Boolean(options.capture);
    this.listeners = this.listeners.filter((one) => one.type !== type || one.listener !== listener || one.capture !== capture);
  }
  dispatchEvent(event) { tell(event, this, []); }
}

class Element extends Listening {
  constructor(tagName) {
    super();
    Object.assign(this, { tagName: tagName.toUpperCase(), nodeType: 1, className: "", hidden: false, disabled: false, checked: false, innerMarkup: "", childNodes: [], parentElement: null, attributes: new Map(), scrollLeft: 0, scrollTop: 0 });
    if (tagName === "input") Object.assign(this, { value: "", defaultValue: "" });
    if (tagName === "textarea") Object.defineProperty(Object.assign(this, { defaultValue: "" }), "value", { configurable: true, enumerable: true, get: () => this.text ?? this.defaultValue, set: (text) => { this.text = text; } });
    if (tagName === "select") this.offersOptions();
    const properties = new Map();
    this.style = { setProperty: (name, value) => properties.set(name, value), getPropertyValue: (name) => properties.get(name) ?? "" };
  }
  // offersOptions gives a select the value of the option picked last, or else of the one drawn as selected, or the first.
  offersOptions() {
    let picked = null;
    const offered = () => this.querySelectorAll("option");
    Object.defineProperty(this, "value", { get: () => picked ?? (offered().find((one) => one.selected || one.hasAttribute("selected")) ?? offered()[0])?.getAttribute("value") ?? "", set: (value) => { picked = value; } });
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
  get nodeName() { return this.tagName; }
  get parentNode() { return this.parentElement; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get childElementCount() { return this.children.length; }
  get nextSibling() { return this.parentElement?.childNodes[this.parentElement.childNodes.indexOf(this) + 1] ?? null; }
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
  getAttribute(name) { return this.attributes.get(name) ?? (name === "class" && this.className ? this.className : null); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === "value") this.value = this.defaultValue = String(value); }
  removeAttribute(name) { this.attributes.delete(name); }
  hasAttribute(name) { return name === "hidden" || name === "disabled" ? this[name] : this.attributes.has(name); }
  // dataset is the attributes that start with data-, by the rest of their names.
  get dataset() {
    const attribute = (name) => "data-" + name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
    return new Proxy(this, { get: (el, name) => el.attributes.get(attribute(name)), set: (el, name, value) => { el.setAttribute(attribute(name), value); return true; },
      deleteProperty: (el, name) => { el.removeAttribute(attribute(name)); return true; } });
  }
  set dataset(values) { Object.assign(this.dataset, values); }
  // title is the attribute's words, as a browser has it.
  get title() { return this.getAttribute("title") ?? ""; }
  set title(words) { this.setAttribute("title", words); }
  dispatchEvent(event) {
    const around = [];
    for (let el = this.parentElement; el; el = el.parentElement) around.push(el);
    // A test may put a window of its own in place of this one, which then hears nothing.
    if (this.isConnected) around.push(document, ...(window instanceof Listening ? [window] : []));
    tell(event, this, around);
  }
  scrollIntoView() {}
  // reportValidity says whether a form's fields hold what they must, which a test that has one refuse writes over.
  reportValidity() { return true; }
  // click presses the element, which does nothing while it is disabled.
  click() { if (!this.disabled) this.dispatchEvent({ type: "click", bubbles: true }); }
  // insert puts nodes at index among the element's own, which stay where they are, and keep the focus, as in a browser.
  insert(index, nodes) {
    const [before, after] = [this.childNodes.slice(0, index), this.childNodes.slice(index)].map((held) => held.filter((node) => !(node instanceof Element && nodes.includes(node))));
    for (const node of nodes) if (node instanceof Element) { node.remove(); node.parentElement = this; }
    this.childNodes = [...before, ...nodes, ...after];
  }
  append(...nodes) { this.insert(this.childNodes.length, nodes); }
  prepend(...nodes) { this.insert(0, nodes); }
  insertBefore(node, next) { this.insert(next ? this.childNodes.indexOf(next) : this.childNodes.length, [node]); }
  // moveBefore moves node without taking it out of the page, so what has the focus in it keeps it.
  moveBefore(node, next) {
    const focused = document.activeElement;
    this.insertBefore(node, next);
    document.activeElement = focused;
  }
  before(...nodes) { this.parentElement?.insert(this.parentElement.childNodes.indexOf(this), nodes); }
  after(...nodes) { this.parentElement?.insert(this.parentElement.childNodes.indexOf(this) + 1, nodes); }
  replaceWith(...nodes) { this.before(...nodes); this.remove(); }
  replaceChildren(...nodes) {
    for (const child of this.children) if (!nodes.includes(child)) child.remove();
    Object.assign(this, { innerMarkup: "", childNodes: [], scrollLeft: 0, scrollTop: 0 }); // emptied, it has nothing to be scrolled over
    this.append(...nodes);
  }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  remove() {
    if (this.contains(document.activeElement)) document.activeElement = document.body;
    if (this.parentElement) this.parentElement.childNodes = this.parentElement.childNodes.filter((node) => node !== this);
    this.parentElement = null;
  }
  matches(selector) { return split(selector, /,/).some((one) => isIn(this, split(one.replaceAll(">", " > ").trim(), /\s/).filter(Boolean))); }
  closest(selector) { return this.matches(selector) ? this : this.parentElement && this.parentElement.closest(selector); }
  querySelectorAll(selector) { return this.children.flatMap((el) => [...(el.matches(selector) ? [el] : []), ...el.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  get isConnected() { return document.body.contains(this); }
  get ownerDocument() { return document; }
  scrollTo() {}
  focus() {
    const focused = document.activeElement;
    document.activeElement = this;
    if (focused && focused !== this) for (const event of [{ type: "blur" }, { type: "focusout", bubbles: true }]) focused.dispatchEvent(event);
    for (const event of [{ type: "focus" }, { type: "focusin", bubbles: true }]) this.dispatchEvent(event);
  }
  blur() { if (document.activeElement === this) document.body.focus(); }
  // The room that the element takes and where it stands, which a test sets.
  left = 0;
  top = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  clientWidth = 0;
  clientHeight = 0;
  scrollWidth = 0;
  scrollHeight = 0;
  getBoundingClientRect() {
    const { left, top, offsetWidth: width, offsetHeight: height } = this;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  // getClientRects are its boxes: none while it is out of the page, or it, or what holds it, is hidden.
  getClientRects() { return !this.isConnected || this.closest("[hidden]") ? [] : [this.getBoundingClientRect()]; }
  get open() { return this.hasAttribute("open"); }
  set open(isOpen) { if (isOpen) this.setAttribute("open", ""); else this.removeAttribute("open"); }
  showModal() {
    this.open = true;
    this.querySelector("[autofocus]")?.focus();
  }
  showPopover() {}
  // close says nothing of a dialog that is closed already, as a browser's doesn't.
  close() {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent({ type: "close" });
  }
}

globalThis.document = Object.assign(new Listening(), { head: new Element("head"), body: new Element("body"), documentElement: new Element("html"), styleSheets: [], createElement: (tagName) => new Element(tagName),
  createElementNS: (namespace, tagName) => new Element(tagName), getElementById: () => null, querySelector: (selector) => document.body.querySelector(selector), querySelectorAll: (selector) => document.body.querySelectorAll(selector), activeElement: null });
globalThis.window = Object.assign(new Listening(), { innerHeight: 900 });
globalThis.location = new URL("https://cobranch.test/acme");
