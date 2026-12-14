// Loads the page's own code (the files in ../web) for the tests, inside a
// stand-in for the browser, with no browser and no app.
//
// The files are ES modules. Node can run those inside a made-up world
// ("sandbox") when it is started with --experimental-vm-modules, which
// run.sh does. The one file that talks to the app, host.js, is swapped for a
// stand-in, so the tests can see every shell command the code asks for.
const fs = require("fs"), path = require("path"), vm = require("vm");

const WEB = path.join(__dirname, "..", "web");

// loadWidget(sandbox, fakeRun) gives what column.js and parts.js hand out,
// under the names the tests use.
exports.loadWidget = async function (sandbox, fakeRun) {
  if (!vm.SourceTextModule) throw new Error("start node with --experimental-vm-modules (zsh tests/run.sh does)");
  const context = vm.isContext(sandbox) ? sandbox : vm.createContext(sandbox);
  const made = {};
  const host = new vm.SyntheticModule(["run", "log"], function () {
    this.setExport("run", fakeRun);
    this.setExport("log", () => {});
  }, { context, identifier: path.join(WEB, "host.js") });
  made[path.join(WEB, "host.js")] = host;

  const moduleAt = (file) => {
    if (!made[file]) {
      if (!file.startsWith(WEB + path.sep)) throw new Error("outside the web folder: " + file);
      made[file] = new vm.SourceTextModule(fs.readFileSync(file, "utf8"), { context, identifier: file });
    }
    return made[file];
  };
  const linker = (specifier, from) => moduleAt(path.resolve(path.dirname(from.identifier), specifier));

  const entry = new vm.SourceTextModule(
    'export { initialState, updateState, view, init, refreshFrequency, commandFor } from "./column.js";\n' +
    'export { parts } from "./parts.js";\n',
    { context, identifier: path.join(WEB, "tests-entry.js") });
  await entry.link(linker);
  await entry.evaluate();
  const n = entry.namespace;
  return {
    parts: n.parts, initialState: n.initialState, updateState: n.updateState, init: n.init,
    render: n.view, refreshFrequency: n.refreshFrequency, command: n.commandFor("/somewhere/scripts"),
  };
};
