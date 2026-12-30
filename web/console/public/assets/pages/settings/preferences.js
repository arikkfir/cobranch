// Your settings · Preferences (Figma "Settings", Preferences): how Cobranch looks for the viewer. The theme is kept with them
// (lib/theme.js), so every browser they sign in from follows it, as it does the switch under their picture.

import { h } from "../../lib/dom.js";
import { onThemeChange, setTheme, theme } from "../../lib/theme.js";
import { failure, settingsCard } from "../../lib/ui/containers.js";
import { editableWord, sentence, sentences } from "../../lib/ui/forms.js";

export const tab = { label: "Preferences", order: 10, glyph: "sun" };

// looks are what each theme is called in the menu, then its sentence, before, by and after its word, then what a theme that
// couldn't be saved does here.
const looks = {
  system: ["As your device does", "Cobranch looks ", "as your device does", " light or dark.", "It looks as your device does"],
  light: ["Light", "Cobranch is ", "light", " whatever your device is.", "It stays light"],
  dark: ["Dark", "Cobranch is ", "dark", " whatever your device is.", "It stays dark"],
};

// showNewTheme has the page drawn last say the theme that was chosen elsewhere, such as under the viewer's picture.
let showNewTheme = () => {};
onThemeChange(() => showNewTheme());

export default ({ restate }) => {
  const problem = failure(), before = h("span"), after = h("span"), slot = h("div");
  let shown;
  const say = (value) => {
    shown = value;
    [before.textContent, , after.textContent] = looks[value].slice(1);
  };
  // A theme that couldn't be kept still stands in this browser, so the word holds it, and picking it again tries again.
  const save = (value) => {
    say(value);
    problem.el.hidden = true;
    const saving = setTheme(value).catch(() => {
      problem.fail({ title: "Your theme isn’t kept with you", message: "Cobranch couldn’t save it. " + looks[value].at(-1) + " in this browser: choose it again to try once more." });
      throw Object.assign(new Error(""), { value, isKept: false });
    });
    restate();
    return saving;
  };
  const draw = () => {
    say(theme());
    slot.replaceChildren(sentences(sentence(before, editableWord("Theme", looks[shown][2], { value: shown, choices: Object.entries(looks).map(([value, [words]]) => [value, words]), wordsOf: (value) => looks[value][2], save }), ",", after),
      sentence("The menu under your picture has the same switch.")));
  };
  draw();
  showNewTheme = () => {
    if (theme() === shown) return;
    draw();
    restate();
  };
  return settingsCard({ title: "Preferences", about: "How Cobranch looks for you, in every browser you sign in from." }, problem.el, slot);
};
