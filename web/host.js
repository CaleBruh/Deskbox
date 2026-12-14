// The one door from the page to the Mac: ask the app to run a shell command.
//
// run(command) gives a promise of what the command printed. (The widgets
// were first written for Übersicht, which has a run() that works the same
// way, so they did not have to change.)
let nextId = 1;
const waiting = {};

window.__hostReply = (id, ok, text) => {
  const w = waiting[id];
  if (!w) return;
  delete waiting[id];
  if (ok) w.resolve(text); else w.reject(new Error("command failed"));
};

export function run(command) {
  return new Promise((resolve, reject) => {
    const door = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.host;
    if (!door) { reject(new Error("not running inside the app")); return; }
    const id = nextId++;
    waiting[id] = { resolve, reject };
    door.postMessage({ kind: "run", id, command: String(command) });
  });
}

// A line for the app's own log (it is put in the self-test report).
export function log(text) {
  try { window.webkit.messageHandlers.host.postMessage({ kind: "log", text: String(text) }); } catch (e) {}
}
