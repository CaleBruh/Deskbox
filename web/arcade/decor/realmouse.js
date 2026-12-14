// Moving the real mouse pointer.
//
// A widget cannot move the pointer itself, so it asks Übersicht to run the
// small script mouse_helper.py in the project folder. Only whole numbers
// are ever put into the command, so nothing else can be slipped into it.
//
// The script does nothing if the pointer is not near where we say it is,
// never holds it for more than 5 seconds, and can be switched off by making
// a file called saves/stickman-mouse-off in the project folder.
import { run } from "../../host.js";
import { PROJECT } from "../config.js";

const PYTHON = "/usr/local/bin/python3";
const whole = (v) => String(Math.round(Number(v) || 0));

function ask(what, numbers) {
  const command = "[ -x " + PYTHON + " ] && " + PYTHON + ' -I "' + (((typeof window !== "undefined" && window.__HOST) || {}).scripts || PROJECT) + '/mouse_helper.py" ' + what + " " + numbers.map(whole).join(" ");
  try { return Promise.resolve(run(command)).then((out) => String(out || "").trim(), () => ""); } catch (e) { return Promise.resolve(""); }
}

export const realMouse = {
  // Keep the pointer where it is, at about (x, y), for this many seconds.
  hold: (x, y, seconds) => ask("hold", [x, y, Math.min(5, seconds)]),
  // Fling the pointer from about (x, y) over to (toX, toY).
  throwTo: (x, y, toX, toY) => ask("throw", [x, y, toX, toY]),
};
