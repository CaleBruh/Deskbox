// Turns the text printed by bin/panels.sh into one entry per panel.
import { COLS } from "./config.js";

// The script prints, for each panel:
//   @@ name
//   LABEL<tab>VALUE
//   body line
//   body line ...
//
// The last part, "@@ data", is not a panel. It holds facts for the games and
// is handed back separately as a list of lines.
export function parseOutput(output) {
  const panels = {};
  const data = [];
  let current = null;
  let inData = false;
  String(output || "").split("\n").forEach((line) => {
    if (line.startsWith("@@ ")) {
      const name = line.slice(3).trim();
      inData = name === "data";
      current = inData ? null : { label: "", value: "", body: [] };
      if (current) panels[name] = current;
    } else if (inData) {
      data.push(line);
    } else if (current && current.label === "" && line.includes("\t")) {
      const parts = line.split("\t");
      current.label = parts[0];
      current.value = parts[1] || "";
    } else if (current) {
      current.body.push(line);
    }
  });
  Object.keys(panels).forEach((id) => {
    const body = panels[id].body;
    while (body.length && body[body.length - 1].trim() === "") body.pop();
    panels[id].body = body.join("\n");
  });
  return { panels, data };
}

// Just the panels.
export function parsePanels(output) {
  return parseOutput(output).panels;
}

// The title line: label on the left, value on the right. It stops two
// characters short of the full width; the last character is the button.
export function titleText(label, value) {
  const room = COLS - 2;
  const gap = Math.max(1, room - label.length - value.length);
  return (label + " ".repeat(gap) + value).slice(0, room) + " ";
}
