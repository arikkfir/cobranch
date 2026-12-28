// Mermaid diagrams in rendered Markdown (docs/cobranch/designs/mermaid-diagrams.mdx): a fenced mermaid block, which the
// API answers as code, draws as its diagram where the block was. Mermaid runs in a frame of its own, the renderer
// frame, which may run script and nothing else: it has no origin, so it holds no session, cookie or storage, and its
// Content Security Policy lets it load only the Console's own files and call nowhere. The Console sends it a diagram's
// source and the theme's colours, takes back an SVG or an error, cleans the SVG and places it in the document's frame,
// which still runs no script.

import { diagram, diagramError, markShrunk, marksOf } from "./ui/document.js";

// assets is where the Console's files came from, under their release, which the renderer frame loads Mermaid, its
// script and the typefaces from.
const assets = new URL("../", import.meta.url);

// maxSourceLength is the longest diagram source Mermaid takes, in characters; a longer one stays as its source.
export const maxSourceLength = 50000;

// drawer answers draw(request), one diagram at a time, through a renderer that start(receive) starts when the first
// diagram asks: a renderer has post(message) and stop(), and hands each message of its frame to receive. A diagram that
// isn't answered within drawTimeoutMs is given up: its renderer is stopped, since Mermaid may never return from it,
// and the next diagram starts another. A renderer that doesn't say it is ready within loadTimeoutMs has failed to
// load, and every diagram after it fails at once, so a page whose Mermaid can't load doesn't wait for each of them.
export function drawer(start, { drawTimeoutMs = 10000, loadTimeoutMs = 30000, timers = globalThis } = {}) {
  const queue = [];
  let renderer = null, ready = false, loadFailed = false, current = null, lastID = 0;
  const stop = () => {
    if (renderer) renderer.stop();
    renderer = null;
    ready = false;
  };
  const finish = (answer) => {
    const { resolve, timeoutID } = current;
    timers.clearTimeout(timeoutID);
    current = null;
    resolve(answer);
    next();
  };
  const giveUp = (error, failedLoad) => {
    stop();
    loadFailed = loadFailed || failedLoad;
    finish({ error });
  };
  const send = () => {
    timers.clearTimeout(current.timeoutID);
    current.timeoutID = timers.setTimeout(() => giveUp("it took too long to draw", false), drawTimeoutMs);
    renderer.post({ ...current.request, id: current.id });
  };
  const receive = (from, message) => {
    if (from !== renderer || !message) return;
    if (message.ready) {
      ready = true;
      if (current) send();
    } else if (current && message.id === current.id) {
      finish(typeof message.svg === "string" ? { svg: message.svg } : { error: String(message.error || "Mermaid gave no drawing") });
    }
  };
  function next() {
    if (current || !queue.length) return;
    current = queue.shift();
    if (loadFailed) return finish({ error: "Mermaid couldn't be loaded" });
    if (ready) return send();
    current.timeoutID = timers.setTimeout(() => giveUp("Mermaid couldn't be loaded", true), loadTimeoutMs);
    if (!renderer) {
      const started = start((message) => receive(started, message));
      renderer = started;
    }
  }
  return (request) => new Promise((resolve) => {
    queue.push({ request, resolve, id: "diagram-" + (++lastID), timeoutID: undefined });
    next();
  });
}

// startFrame starts the renderer frame: sandboxed with scripts alone, so its origin is no one's, under a policy that
// loads script, styles and typefaces from the Console's files and nothing else, off screen but laid out, since
// Mermaid measures the text it draws. Its script is in frames/, which the shell doesn't list, so a page loads it, and
// Mermaid with it, only once a diagram asks.
function startFrame(receive) {
  const policy = `default-src 'none'; script-src ${assets.href}; style-src 'unsafe-inline' ${assets.href}; font-src ${assets.href}`;
  const frame = document.createElement("iframe");
  frame.className = "diagram-renderer";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.srcdoc = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
    '<link rel="stylesheet" href="' + new URL("fonts.css", assets).href + '"><body><script type="module" src="' + new URL("frames/diagram.js", assets).href + '"></script>';
  const listen = (e) => { if (e.source === frame.contentWindow && e.data && typeof e.data === "object") receive(e.data); };
  addEventListener("message", listen);
  document.body.append(frame);
  return {
    post: (message) => frame.contentWindow.postMessage(message, "*"),
    stop: () => { removeEventListener("message", listen); frame.remove(); },
  };
}

const draw = drawer(startFrame);

// series is count of Mermaid's numbered variables, name with each number from first on, which take colours in turn.
const series = (name, count, first, colours) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [name + (first + i), colours[i % colours.length]]));

// look is how diagrams draw now: Mermaid's base theme with the design system's colours and typeface, as the page has
// them, flat and with hairline strokes as the Console's cards. What Mermaid would derive from another colour is named
// here too wherever its result can't be read in one of the themes. Violet is left out: it means an agent.
export function look(token, dark) {
  const surface = token("--color-bg-surface"), text = token("--color-fg-default"), line = token("--color-fg-muted");
  const fill = token("--color-bg-sunken"), stroke = token("--color-border-strong"), divider = token("--color-border-default");
  const info = { tint: token("--color-status-info-bg"), solid: token("--color-status-info-solid") };
  const success = { tint: token("--color-status-success-bg"), solid: token("--color-status-success-solid") };
  const warning = { tint: token("--color-status-warning-bg"), solid: token("--color-status-warning-solid") };
  const danger = { tint: token("--color-status-danger-bg"), solid: token("--color-status-danger-solid") };
  const tints = [fill, info.tint, success.tint, warning.tint, danger.tint];
  // A branch's name stands on its line's colour, so no line is amber, which takes no text.
  const lines = [token("--color-bg-inverse"), info.solid, success.solid, danger.solid];
  const lineTexts = [token("--color-fg-inverse"), ...Array(3).fill(token("--color-fg-on-solid"))];
  const axisColours = ["Title", "Label", "Tick", "Line"].flatMap((part) => ["x", "y"].map((axis) => [axis + "Axis" + part + "Color", text]));
  return {
    dark,
    fontFamily: token("--font-sans"),
    variables: {
      useGradient: false, fontSize: "14px",
      background: surface, primaryColor: fill, primaryTextColor: text, primaryBorderColor: stroke, lineColor: line,
      secondaryColor: info.tint, secondaryTextColor: text, tertiaryColor: surface, tertiaryTextColor: text, edgeLabelBackground: surface,
      clusterBkg: surface, clusterBorder: divider, titleColor: text,
      noteBkgColor: warning.tint, noteTextColor: text, noteBorderColor: warning.solid,
      actorBkg: fill, actorBorder: stroke, actorTextColor: text, signalColor: line, signalTextColor: text,
      labelBoxBkgColor: fill, labelBoxBorderColor: stroke, labelTextColor: text, loopTextColor: text,
      activationBkgColor: fill, activationBorderColor: stroke,
      rowOdd: surface, rowEven: fill, archGroupBorderColor: stroke,
      gridColor: divider, sectionBkgColor2: surface, altSectionBkgColor: fill, excludeBkgColor: fill, todayLineColor: text, vertLineColor: line,
      doneTaskBkgColor: success.tint, doneTaskBorderColor: success.solid, activeTaskBkgColor: info.tint, activeTaskBorderColor: info.solid,
      critBkgColor: danger.tint, critBorderColor: danger.solid,
      pieOpacity: "1", pieStrokeColor: stroke, pieOuterStrokeColor: stroke, ...series("pie", 12, 1, tints),
      ...series("cScale", 12, 0, tints), ...series("cScaleLabel", 12, 0, [text]), ...series("cScaleInv", 12, 0, [stroke]),
      ...series("git", 8, 0, lines), ...series("gitBranchLabel", 8, 0, lineTexts), ...series("gitInv", 8, 0, [text]),
      xyChart: { backgroundColor: surface, titleColor: text, dataLabelColor: text, legendTextColor: text, ...Object.fromEntries(axisColours),
        plotColorPalette: [info.solid, text, success.solid, danger.solid].join() },
    },
    // What hides a line behind words is the ground the drawing lies on, which its document names (.diagram).
    css: "*{filter:none!important}.edgeLabel rect,.labelBkg,.shape-ground{fill:var(--diagram-ground)!important;opacity:1!important}" +
      `.node rect.basic{rx:${token("--radius-xs")}}.grid .tick line{stroke:${divider}}` + ".node rect,.node polygon,.node path,.node circle,.actor{stroke-width:1px!important}",
  };
}

// reason is why a diagram can't be drawn, as its note says it: the first line of Mermaid's error, without the error's
// type before it and the colon that led to the lines it quoted, and starting in lower case, since it follows "This
// diagram can't be drawn: ".
export function reason(error) {
  const line = String(error).split("\n")[0].trim().replace(/^\w*Error:\s*/, "").replace(/[:.]+$/, "");
  return /^[A-Z][a-z]/.test(line) && !line.startsWith("Mermaid") ? line[0].toLowerCase() + line.slice(1) : line;
}

// unsafe are the elements a drawing never keeps: what runs, what embeds HTML or another document, and what animates
// an attribute into a value nobody checked.
const unsafe = "script, foreignObject, iframe, object, embed, animate, set, animateTransform, animateMotion";

// clean makes svg, a drawing the renderer frame answered, only a drawing: without the elements in unsafe, without
// event handlers, and with no link or reference but to a part of itself (#id), so a link's content stays and the link
// goes. The document's frame runs no script and follows only web links whatever a drawing holds; this keeps a drawing
// from being more than the document around it may be.
export function clean(svg) {
  svg.querySelectorAll(unsafe).forEach((el) => el.remove());
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    for (const { name, value } of [...el.attributes]) {
      const local = name.toLowerCase();
      if (local.startsWith("on") || ((local === "href" || local === "xlink:href") && !value.trim().startsWith("#"))) el.removeAttribute(name);
    }
    if (el.localName === "a") el.replaceWith(...el.childNodes);
  }
  return svg;
}

// overLines are a drawing's shapes that lie over lines: a sequence's note, a chart's bar and a timeline's box.
const overLines = "rect.note, rect.task, .timeline-node .node-bkg";

// ground puts the page's ground under each shape that lies over lines, which would cross its words through its tint.
export function ground(svg) {
  for (const shape of svg.querySelectorAll(overLines)) {
    const under = shape.cloneNode();
    under.removeAttribute("id");
    under.setAttribute("class", "shape-ground");
    shape.before(under);
  }
  return svg;
}

// parse reads the SVG text the renderer answered into doc's own element, cleaned, or null when it isn't an SVG. It
// reads it as HTML, which takes what Mermaid writes and XML refuses, such as a link whose namespace it never declared;
// a parsed document runs nothing.
function parse(text, doc) {
  const svg = new DOMParser().parseFromString(text, "text/html").body.firstElementChild;
  if (!svg || svg.localName !== "svg") return null;
  return doc.importNode(ground(clean(svg)), true);
}

// diagramSource is the source of the Mermaid diagram a block of a message's HTML holds, or null for any other
// element: a pre whose one child is code marked language-mermaid, as the API answers a fenced mermaid block.
export function diagramSource(node) {
  const code = node.tagName === "PRE" && node.children.length === 1 ? node.children[0] : null;
  return code && code.tagName === "CODE" && code.className === "language-mermaid" ? code.textContent : null;
}

// drawingWidth is the width a drawing has at full size, in pixels, as its viewBox says it ("minX minY width
// height"), or 0 when it says none: Mermaid sizes a drawing to its viewBox and lets its document shrink it.
export function drawingWidth(viewBox) {
  const parts = String(viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  return parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 ? parts[2] : 0;
}

// markIfShrunk marks a diagram's figure as shrunk or not, by how wide its drawing is at full size.
const markIfShrunk = (figure) => markShrunk(figure, drawingWidth(figure.querySelector("svg")?.getAttribute("viewBox")));

// markShrunkDiagrams marks each diagram of a rendered document's frame as shrunk or not, as the frame's width now
// makes it.
export function markShrunkDiagrams(frame) {
  const doc = frame.contentDocument;
  if (doc) doc.querySelectorAll("figure.diagram").forEach(markIfShrunk);
}

// shrunkDiagram is the shrunk diagram a click or a key press in a rendered document asks to open at full size, or
// null: a click on one, or Enter or Space while one has the focus.
export function shrunkDiagram(e) {
  if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return null;
  const figure = e.target.closest ? e.target.closest("figure.diagram-shrunk") : null;
  return figure && (e.type === "click" || figure === e.target) ? figure : null;
}

// sources holds each drawn diagram's source by its figure, so the diagram draws again when the theme changes.
const sources = new WeakMap();

// drawDiagrams draws the diagrams of a rendered document's frame: each mermaid block that hasn't failed, in place of
// the block, and again each diagram drawn before, in the theme the page has now; fit sizes the frame to its content
// after each. A diagram keeps its block's marks, such as a diff's added or removed (classes that start with md-). One
// that can't be drawn stays as its source under a line that says why. A frame that left the page draws no more.
export async function drawDiagrams(frame, fit) {
  const doc = frame.contentDocument;
  if (!doc) return;
  const style = getComputedStyle(document.documentElement);
  const drawn = look((name) => style.getPropertyValue(name).trim(), style.colorScheme === "dark");
  const blocks = [...doc.querySelectorAll("pre > code.language-mermaid")].map((code) => code.parentElement).filter((pre) => !pre.dataset.diagram);
  for (const block of [...[...doc.querySelectorAll("figure.diagram")].filter((figure) => sources.has(figure)), ...blocks]) {
    if (!frame.isConnected || frame.contentDocument !== doc) return;
    const source = sources.get(block) ?? block.textContent;
    const answer = source.length > maxSourceLength ? { error: "its source is over 50,000 characters" }
      : await draw({ source, look: drawn, width: doc.body.clientWidth });
    const svg = answer.svg ? parse(answer.svg, doc) : null;
    if (!block.isConnected) continue;
    if (svg) {
      const figure = block.localName === "figure" ? block : diagram(svg, marksOf(block));
      if (figure === block) figure.replaceChildren(svg);
      else block.replaceWith(figure);
      sources.set(figure, source);
      markIfShrunk(figure);
    } else if (block.localName === "pre") {
      block.dataset.diagram = "failed";
      block.before(diagramError(reason(answer.error || "Mermaid gave no drawing")));
    }
    fit();
  }
}
