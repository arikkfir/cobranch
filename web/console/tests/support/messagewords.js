// The stand-in for a browser's parser of a message's HTML (lib/chat.js messageNodes), for the tests of what holds a message: it
// answers the message's words alone.
globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
globalThis.DOMParser = class { parseFromString(html) { return { body: { childNodes: [{ nodeType: Node.TEXT_NODE, data: html.replace(/<[^>]*>/g, "") }] } }; } };
document.createTextNode = (data) => data;
