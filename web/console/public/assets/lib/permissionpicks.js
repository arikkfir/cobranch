// The checkboxes that choose what a role, or a personal token, may do.

import { h } from "./dom.js";
import { checkbox, option, optionsField } from "./ui/forms.js";

// permissionPicks are a checkbox for each permission of labels, as people read them, by the area of Cobranch it is about,
// those in checked ticked: el, and picked, which answers the IDs of those ticked. What checked holds beside them, which
// labels no longer lists, comes last, so that saving drops none unseen.
export function permissionPicks(labels, checked = []) {
  const boxes = new Map([...labels.map((p) => p.id), ...checked].map((id) => [id, checkbox({ value: id, checked: checked.includes(id) })]));
  const areas = [...Map.groupBy(labels, (p) => p.group)].map(([area, permissions]) => optionsField(area, permissions.map((p) => option(boxes.get(p.id), p.label))));
  const others = [...boxes].filter(([id]) => !labels.some((p) => p.id === id));
  return { el: h("div", { class: "permission-picks" }, areas, others.length ? optionsField("Others", others.map(([id, box]) => option(box, h("code", {}, id)))) : null),
    picked: () => [...boxes].filter(([, box]) => box.checked).map(([id]) => id) };
}
