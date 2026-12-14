#!/usr/bin/env python3
"""Copies the widget code into this project's web/arcade folder.

For now the games and decorations are still worked on in the Übersicht
widgets folder, where their tests run. This copies them here and makes the
few changes they need to run in the app instead of in Übersicht. Each change
must find its line exactly once, or it stops: so if the code it expects has
moved, you find out here and not on the desktop.

Run it, then ./build.sh.
"""
import os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.expanduser("~/Library/Application Support/Übersicht/widgets/lib/arcade")
TARGET = os.path.join(HERE, "web", "arcade")

HOST = '(typeof window !== "undefined" && window.__HOST) || {}'
CHANGES = {
    "shell.js": [
        ('import { run } from "uebersicht";', 'import { run } from "../host.js";'),
        ('const DESKTOP_APPS = ["com.apple.finder", "tracesOf.Uebersicht"];', 'const DESKTOP_APPS = ["com.apple.finder", "tracesOf.Uebersicht", "local.deskbox"];'),
    ],
    "files.js": [
        ('import { run } from "uebersicht";', 'import { run } from "../host.js";'),
    ],
    "decor/realmouse.js": [
        ('import { run } from "uebersicht";', 'import { run } from "../../host.js";'),
        ("PROJECT + '/mouse_helper.py\" '", "((" + HOST + ").scripts || PROJECT) + '/mouse_helper.py\" '"),
    ],
    "config.js": [
        ('export const PROJECT = "$HOME/Desktop/Geektool";', 'export const PROJECT = (' + HOST + ').data || ".";     // the folder the app keeps its saves in'),
    ],
}

# The checks. They were written to load the widget as Übersicht compiled it;
# here they load the files in web/ directly (see tests/load.js).
TEST_SOURCE = os.path.join(HERE, "..", "tests", "test_arcade.js")
TEST_TARGET = os.path.join(HERE, "tests", "test_arcade.js")
TEST_CHANGES = [
    ("""// Checks the fourth-column widget without needing to see the screen.
// It loads the widget exactly as Übersicht compiled it and runs it against
// a small stand-in for the browser. Run with: zsh tests/run.sh
const fs = require("fs"), vm = require("vm");
const code = fs.readFileSync(process.argv[2], "utf8");     // the widget as Übersicht compiled it
const output = fs.readFileSync(process.argv[3], "utf8");   // what bin/panels.sh printed
""", """// Checks the games, the decorations and the column without needing to see
// the screen. It loads the code in ../web (see load.js) and runs it against
// a small stand-in for the browser. Run with: zsh tests/run.sh
const fs = require("fs"), vm = require("vm");
const { loadWidget } = require("./load.js");
const output = fs.readFileSync(process.argv[2], "utf8");   // what scripts/panels.sh printed
"""),
    ("""  html: (type, props, ...kids) => ({ type, props: props || {}, kids: kids.flat(Infinity) }),
  require: (name) => { if (name === "uebersicht") return { run: fakeRun }; throw new Error("no module " + name); },
};
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const w = sandbox.require("arcade-jsx");
const P = w.parts;
""", """};
sandbox.global = sandbox;
vm.createContext(sandbox);
let w, P;     // the page's code and its shared tools, loaded at the start below
"""),
    ("""(async () => {
  // ---- the column ---------------------------------------------------------
""", """(async () => {
  w = await loadWidget(sandbox, fakeRun);
  P = w.parts;
  // ---- the column ---------------------------------------------------------
"""),
    ("""/bin\\/panels\\.sh"$/.test(w.command)""", """/scripts\\/panels\\.sh'$/.test(w.command)"""),
    # (In the checks there is no app, so the helper script is looked for in ".".)
    ("""-I "\\$HOME\\/Desktop\\/Geektool\\/mouse_helper\\.py" (hold|throw)""", """-I "\\.\\/mouse_helper\\.py" (hold|throw)"""),
]
TEST_EVERY = [('"UB/COMMAND_RAN"', '"COMMAND_RAN"', 3)]


def copy_tests():
    if not os.path.isfile(TEST_SOURCE):
        print("no checks to copy (", TEST_SOURCE, "is not there )")
        return
    with open(TEST_SOURCE, encoding="utf-8") as f:
        text = f.read()
    for old, new in TEST_CHANGES:
        if text.count(old) != 1:
            sys.exit("test_arcade.js: expected exactly one place reading: " + old[:70])
        text = text.replace(old, new)
    for old, new, times in TEST_EVERY:
        if text.count(old) != times:
            sys.exit("test_arcade.js: expected %d of %s, found %d" % (times, old, text.count(old)))
        text = text.replace(old, new)
    with open(TEST_TARGET, "w", encoding="utf-8") as f:
        f.write(text)
    print("copied the checks into tests/")


def main():
    if not os.path.isdir(SOURCE):
        sys.exit("cannot find the widget code at " + SOURCE)
    if os.path.isdir(TARGET):
        shutil.rmtree(TARGET)
    shutil.copytree(SOURCE, TARGET, ignore=shutil.ignore_patterns(".*", "*.bak", "__pycache__"))
    for name, pairs in CHANGES.items():
        path = os.path.join(TARGET, name)
        with open(path, encoding="utf-8") as f:
            text = f.read()
        for old, new in pairs:
            if text.count(old) != 1:
                sys.exit(name + ": expected exactly one line reading: " + old)
            text = text.replace(old, new)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    left = []
    for folder, _, names in os.walk(TARGET):
        for n in names:
            if n.endswith(".js"):
                with open(os.path.join(folder, n), encoding="utf-8") as f:
                    if '"uebersicht"' in f.read():
                        left.append(os.path.relpath(os.path.join(folder, n), TARGET))
    if left:
        sys.exit("still asking for Übersicht: " + ", ".join(left))
    count = sum(len(names) for _, _, names in os.walk(TARGET))
    print("copied", count, "files into web/arcade")
    copy_tests()

if __name__ == "__main__":
    main()
