// Facts about this Mac that the games can use.
//
// They come from the "@@ data" part of bin/panels.sh, which the column
// widget reads once a minute. A game never runs commands itself; it asks
// here. Any fact can be missing, so always allow for that:
//
//   const f = facts();
//   f.weather   "rain", "sun", "other", or undefined
//   f.charger   true, false, or undefined
//   f.busy      0 (idle) up to 1 or more (very busy), or undefined
//   f.files     a list of { name, bytes, size } with size as text ("752M");
//               biggest first; an empty list if there is none
//   f.procs     a list of { name, cpu } for the busiest programs right now,
//               busiest first (cpu is a share of one core, 0 to 100 or
//               more); an empty list if there is none

let current = { files: [], procs: [] };

// 10737418240 -> "10.0G". Same rounding as the human helper in bin/_lib.sh.
export function sizeText(bytes) {
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(1) + "G";
  if (bytes >= 1048576) return Math.round(bytes / 1048576) + "M";
  if (bytes >= 1024) return Math.round(bytes / 1024) + "K";
  return bytes + "B";
}

// Turn the lines of the data section into a facts object.
export function parseFacts(lines) {
  const out = { files: [], procs: [] };
  lines.forEach((line) => {
    const eq = line.indexOf("=");
    if (eq < 1) return;
    const key = line.slice(0, eq), value = line.slice(eq + 1);
    if (key === "weather" && ["rain", "sun", "other"].includes(value)) out.weather = value;
    else if (key === "charger") out.charger = value === "on";
    else if (key === "busy" && !isNaN(parseFloat(value))) out.busy = parseFloat(value);
    else if (key === "file") {
      const tab = value.indexOf("\t");
      const bytes = parseInt(value.slice(0, tab), 10);
      const name = value.slice(tab + 1);
      if (tab > 0 && bytes > 0 && name) out.files.push({ name, bytes, size: sizeText(bytes) });
    } else if (key === "proc") {
      const tab = value.indexOf("\t");
      const cpu = parseFloat(value.slice(0, tab));
      const name = value.slice(tab + 1).trim();
      if (tab > 0 && !isNaN(cpu) && name) out.procs.push({ name, cpu });
    }
  });
  return out;
}

export function setFacts(facts) {
  current = facts && facts.files ? facts : { files: [], procs: [] };
  if (!current.procs) current.procs = [];
}

export function facts() {
  return current;
}
