// Usernames in the Console: the one name, from one namespace for people and agents, that names a principal
// installation-wide (design: usernames). A username field checks the name typed into it as the viewer types, first its
// shape and then whether anyone holds it, with the REST API.

import { api } from "./api.js";
import { formField, showError, showHelp, textField } from "./ui/forms.js";
import { usernameMaxLength, usernameRules, usernameShape, usernameVerdict } from "./usernamedata.js";

// usernameField is a username's Form field, under label and over help that says what it takes, then whether the name typed
// is free, taken or of the wrong shape, asking the REST API a moment after the viewer stops typing: value is the name
// it starts with, own the principal's username now, which counts as free and of which it says ownHelp, and note what
// it adds to a name that may be taken; size and code are its Field's. Its check() answers whether the name typed may be
// sent, once the REST API answered about that very name; set(name) types name into it.
export function usernameField({ label = "Username", value = "", own = null, ownHelp = "", note = "", size, code }) {
  const box = textField({ size, code, name: "username", required: true, value: value || "", maxlength: usernameMaxLength, autocomplete: "off", spellcheck: false, autocapitalize: "none" });
  const el = formField(label, box, value ? note : (usernameRules + " " + note).trim());
  const say = ({ ok, help }) => (ok ? showHelp(el, (help + " " + note).trim()) : showError(el, help));
  let timer = 0;
  const ask = () => {
    const typed = box.value.trim();
    const wrong = usernameShape(typed);
    if (wrong) {
      say({ ok: false, help: wrong });
      return Promise.resolve(false);
    }
    // An answer to a name typed over since says nothing of the name there now, which is asked about in turn; a check
    // that fails lets nothing through until one succeeds.
    return api("GET", "/usernames/" + encodeURIComponent(typed)).then((check) => {
      if (box.value.trim() !== typed) return ask();
      const verdict = usernameVerdict(check, own, ownHelp);
      say(verdict);
      return verdict.ok;
    }, (err) => {
      if (box.value.trim() !== typed) return ask();
      say({ ok: false, help: "Couldn't check " + typed + ": " + err.message });
      return false;
    });
  };
  box.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(ask, 300);
  });
  if (value) ask();
  return { el, input: box, check: () => { clearTimeout(timer); return ask(); }, set: (name) => { box.value = name; clearTimeout(timer); timer = setTimeout(ask, 300); } };
}
