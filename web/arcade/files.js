// Reading and writing small files in the project's "saves" folder.
//
// A widget cannot touch files directly; it has to ask Übersicht to run a
// shell command. That is risky if the text being saved ends up inside the
// command, because text can be made to look like a command. So the text is
// first turned into base64, which is only letters, digits, + / and =, and
// the shell turns it back. Nothing in a save can ever be run.
import { run } from "../host.js";
import { PROJECT } from "./config.js";

const DIR = PROJECT + "/saves";

// Only these names may be used, so a file name can never carry a command.
const ALLOWED = ["arcade-saves.json", "arcade-report.json"];

function toBase64(text) {
  return btoa(unescape(encodeURIComponent(text)));
}

// Write the text to saves/<name>. It is written to a temporary file first
// and then renamed, so a half-written file is never left behind.
export function writeFile(name, text) {
  if (!ALLOWED.includes(name)) return Promise.reject(new Error("file name not allowed"));
  const file = DIR + "/" + name;
  return run(
    'mkdir -p "' + DIR + '" && ' +
    "printf %s '" + toBase64(text) + "' | /usr/bin/base64 -D > \"" + file + '.tmp" && ' +
    'mv "' + file + '.tmp" "' + file + '"'
  );
}

// Read saves/<name>. Gives back "" if the file is not there.
export function readFile(name) {
  if (!ALLOWED.includes(name)) return Promise.reject(new Error("file name not allowed"));
  return run('cat "' + DIR + "/" + name + '" 2>/dev/null || true');
}

// The real weather, for the Lemonade Stand game. The Weather geeklet on
// this desktop already fetches it every 15 minutes and keeps it in a file;
// this only reads that file, so the game makes no requests of its own.
// Gives one line: temperature in F, a weather code, and a few words, with
// tabs between them. Gives "" if the file is not there. The command is
// fixed: nothing from the game is put into it.
export function readWeather() {
  return run(
    "/usr/bin/jq -r '[.current_condition[0].temp_F, .current_condition[0].weatherCode, .current_condition[0].weatherDesc[0].value] | @tsv' " +
    '"${TMPDIR:-/tmp}/geeklet-wttr.json" 2>/dev/null || true'
  );
}

// This Mac's own numbers, for the Disk Miner game: when it was last started,
// how busy it is, and how full its disk is. Three lines. The command is
// fixed: nothing from the game is put into it. It only reads.
export function readMac() {
  return run(
    "/usr/sbin/sysctl -n kern.boottime vm.loadavg 2>/dev/null; " +
    "(/bin/df -k /System/Volumes/Data 2>/dev/null || /bin/df -k / 2>/dev/null) | /usr/bin/tail -1"
  );
}
