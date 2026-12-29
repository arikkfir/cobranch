// The values of a thing that has settings, such as an organization or an agent, changed one at a time, as the Editable
// words of its settings change them (lib/ui/forms.js). Each change names the version it was decided on, so that nobody
// overwrites what somebody else changed meanwhile without having seen it.

import { api } from "./api.js";

const isSame = (one, other) => JSON.stringify(one) === JSON.stringify(other);

// becomes makes thing what now is: the API leaves out a field that holds nothing, which thing then holds no more.
function becomes(thing, now) {
  for (const field of Object.keys(thing)) if (!Object.hasOwn(now, field)) delete thing[field];
  Object.assign(thing, now);
}

// saverOf answers save(field, send, valueOf), the save of the Editable word that changes field of thing, which the page read
// from the API at path, with its version. send(value, ifMatch) is the call that changes it, given the header that names the
// version, and answers the thing as it is since; without it, field alone is patched. valueOf(thing) is the value as the
// word has it, where that isn't the field as it is. thing then holds what the API answered, and changed, given it, has the page
// show the rest of what changed with it.
//
// The changes of one thing go one after the other, each at the version that the one before it made. When somebody else
// changed the thing meanwhile, it is read again: a change of another field is sent once more, and one of the same field is
// refused, with its value since, for the viewer to decide again.
export function saverOf(thing, path, { changed = () => {} } = {}) {
  const change = async (call, valueOf) => {
    const ifMatch = () => ({ "If-Match": `"${thing.version}"` });
    const value = valueOf(thing);
    try {
      return await call(ifMatch());
    } catch (err) {
      if (err.status !== 412) throw err;
    }
    becomes(thing, await api("GET", path));
    if (isSame(valueOf(thing), value)) return call(ifMatch());
    throw Object.assign(new Error("Somebody else changed this meanwhile, to what it says now. Change it again if you still want yours."), { value: valueOf(thing) });
  };
  let last = Promise.resolve();
  return (field, send = (value, ifMatch) => api("PATCH", path, { [field]: value }, ifMatch), valueOf = (one) => one[field]) => (value) => {
    const run = async () => {
      becomes(thing, await change((ifMatch) => send(value, ifMatch), valueOf));
      changed(thing);
    };
    return last = last.then(run, run);
  };
}
