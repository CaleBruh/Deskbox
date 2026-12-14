// Loads the page's own code (the files in ../web) for the tests, inside a
// stand-in for the browser, with no browser and no app.
//
// The files are ES modules. Node can run those inside a made-up world
// ("sandbox") when it is started with --experimental-vm-modules, which
// run.sh does. The one file that talks to the app, host.js, is swapped for a
// stand-in, so the tests can see every shell command the code asks for.
const fs = require("fs"), path = require("path"), vm = require("vm");

const WEB = path.join(__dirname, "..", "web");

// One set of loaded files for each pretend browser, so a file is only ever
// loaded once in it.
const worlds = new WeakMap();
function worldOf(sandbox, fakeRun) {
  if (!vm.SourceTextModule) throw new Error("start node with --experimental-vm-modules (zsh tests/run.sh does)");
  const context = vm.isContext(sandbox) ? sandbox : vm.createContext(sandbox);
  if (worlds.has(context)) return worlds.get(context);
  const made = {};
  made[path.join(WEB, "host.js")] = new vm.SyntheticModule(["run", "log"], function () {
    this.setExport("run", fakeRun);
    this.setExport("log", () => {});
  }, { context, identifier: path.join(WEB, "host.js") });
  const moduleAt = (file) => {
    if (!made[file]) {
      if (!file.startsWith(WEB + path.sep)) throw new Error("outside the web folder: " + file);
      made[file] = new vm.SourceTextModule(fs.readFileSync(file, "utf8"), { context, identifier: file });
    }
    return made[file];
  };
  const linker = (specifier, from) => moduleAt(path.resolve(path.dirname(from.identifier), specifier));
  const world = { context, moduleAt, linker, count: 0 };
  worlds.set(context, world);
  return world;
}

async function run(world, source) {
  const entry = new vm.SourceTextModule(source, { context: world.context, identifier: path.join(WEB, "tests-entry-" + (world.count++) + ".js") });
  await entry.link(world.linker);
  await entry.evaluate();
  return entry.namespace;
}

// loadFile(sandbox, fakeRun, "arcade/games/some-game.js") gives everything
// that one file in web/ hands out.
exports.loadFile = async function (sandbox, fakeRun, file) {
  return run(worldOf(sandbox, fakeRun), 'export * from "./' + file + '";\n');
};

// loadWidget(sandbox, fakeRun) gives what column.js and parts.js hand out,
// under the names the tests use.
exports.loadWidget = async function (sandbox, fakeRun) {
  const n = await run(worldOf(sandbox, fakeRun),
    'export { initialState, updateState, view, init, refreshFrequency, commandFor } from "./column.js";\n' +
    'export { parts } from "./parts.js";\n');
  return {
    parts: n.parts, initialState: n.initialState, updateState: n.updateState, init: n.init,
    render: n.view, refreshFrequency: n.refreshFrequency, command: n.commandFor("/somewhere/scripts"),
  };
};
