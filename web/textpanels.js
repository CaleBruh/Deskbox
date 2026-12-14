// Plain text panels: boxes of text that only show what a script prints.
//
// Each one runs a script from the app's "scripts" folder every so often and
// shows what it printed, in Menlo 11 on 13 px lines. If a script fails or
// prints nothing, the last good text stays. They cannot be clicked: clicks
// go through them to the desktop.
//
// Where each one goes is read from the same map the crew climbs on
// (arcade/decor/desktop-map.js), so the two can never disagree. Moving a
// widget (layout.js) changes the map and then calls placeTextPanels().
import { run } from "./host.js";
import { DESKTOP_MAP } from "./arcade/decor/desktop-map.js";

// name (as in the map), the script, and how often to run it, in seconds.
export const TEXT_PANELS = [
  { name: "CPU", script: "cpu.sh", every: 5 },
  { name: "Memory", script: "memory.sh", every: 10 },
  { name: "Disk", script: "disk.sh", every: 300 },
  { name: "Battery", script: "battery.sh", every: 60 },
  { name: "Status", script: "status.sh", every: 10 },
  { name: "History", script: "history.sh", every: 60 },
  { name: "Network", script: "network.sh", every: 5 },
  { name: "Latency", script: "ping.sh", every: 60 },
  { name: "Weather", script: "weather.sh", every: 900 },
  { name: "Forecast", script: "forecast.sh", every: 900 },
  { name: "Clocks", script: "clocks.sh", every: 30 },
  { name: "Markets", script: "stocks.sh", every: 600 },
  { name: "Documents", script: "docs.sh", every: 300 },
  { name: "System", script: "system.sh", every: 3600 },
  { name: "Agents", script: "agents.sh", every: 600 },
  { name: "Storage", script: "storage.sh", every: 1800 },
  { name: "Big Files", script: "bigfiles.sh", every: 1800 },
  { name: "Sessions", script: "sessions.sh", every: 120 },
];

// Put a path inside single quotes so the shell reads it as one plain word,
// whatever is in it.
export function quote(path) {
  return "'" + String(path).replace(/'/g, "'\\''") + "'";
}

const LINE = 13;
const shown = [];       // one entry per panel on the page
let timers = [];

export function stopTextPanels() {
  timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
  timers = [];
}

export function startTextPanels(desk) {
  stopTextPanels();
  const host = window.__HOST || {};
  const top = Number(host.top) || 0;       // the map measures from the top of the screen, the page from under the menu bar
  TEXT_PANELS.forEach((panel, i) => {
    const place = DESKTOP_MAP.find((m) => m.id === "g:" + panel.name);
    const entry = { name: panel.name, placed: !!place, runs: 0, failed: 0, el: null };
    shown.push(entry);
    if (!place) return;
    const pre = document.createElement("pre");
    pre.className = "text-panel";
    pre.style.width = place.w + "px";
    pre.style.height = Math.ceil(place.h / LINE) * LINE + "px";     // whole lines only: never half a row of text
    desk.appendChild(pre);
    entry.el = pre;
    entry.place = place;
    placeOne(entry, top);
    // "|| true": a script that prints its text and then reports a failure
    // (the battery one does) still has its text shown, as GeekTool did.
    const command = "/usr/bin/env WIDTH=50 /bin/zsh " + quote(host.scripts + "/" + panel.script) + " || true";
    const refresh = () => { const began = Date.now(); return run(command).then((text) => {
      entry.runs += 1;
      entry.ms = Date.now() - began;
      const clean = String(text || "").replace(/\n+$/, "");
      if (clean && pre.textContent !== clean) pre.textContent = clean;
    }, () => { entry.failed += 1; }); };
    // Start them a little apart, so eighteen scripts do not all run at once.
    timers.push(setTimeout(() => { refresh(); timers.push(setInterval(refresh, panel.every * 1000)); }, 100 + i * 120));
  });
}

function placeOne(entry, top) {
  entry.el.style.left = entry.place.x + "px";
  entry.el.style.top = (entry.place.y - top) + "px";
}

// Put every panel where the map says now (after a widget was moved).
export function placeTextPanels() {
  const top = Number((window.__HOST || {}).top) || 0;
  shown.forEach((entry) => { if (entry.el) placeOne(entry, top); });
}

// What each panel shows right now, for the self-test.
export function textPanelReport() {
  return shown.map((p) => {
    const lines = p.el && p.el.textContent ? p.el.textContent.split("\n") : [];
    return {
      name: p.name, placed: p.placed, runs: p.runs, failed: p.failed, ms: p.ms, rows: lines.length,
      longest: lines.reduce((most, l) => Math.max(most, Array.from(l).length), 0),
      fits: p.el ? lines.length * LINE <= p.el.getBoundingClientRect().height : false,
      at: p.el ? [p.el.getBoundingClientRect().left, p.el.getBoundingClientRect().top] : null,
    };
  });
}
