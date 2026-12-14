// The fourth column: what it remembers and what it should look like.
//
// Nothing in this file touches the page. view() only describes the column,
// as a tree of plain objects: { type, props, kids }. main.js makes the page
// match the tree. Keeping the two apart means the column can be checked
// without a browser (see the tests folder).
import { PANELS, RULE } from "./arcade/config.js";
import { parseOutput, titleText } from "./arcade/panels.js";
import { gameHost, initShell } from "./arcade/shell.js";
import { parseFacts, setFacts } from "./arcade/desktop.js";
import { panelText } from "./arcade/games/benchmarks.js";
import { decorHost, walkerHost } from "./arcade/decor.js";

// The info script is run once a minute.
export const refreshFrequency = 60 * 1000;
export const commandFor = (scripts) => "/bin/zsh '" + String(scripts).replace(/'/g, "'\\''") + "/panels.sh'";

// One piece of the tree. Kids are other pieces or plain text; an empty
// place (null) is allowed and draws nothing.
export const h = (type, props, ...kids) => ({ type, props: props || {}, kids: kids.flat(Infinity) });

// What the column remembers: the latest text for each panel, and which
// game is open (none to begin with, so the desktop always starts disguised).
export const initialState = { panels: {}, open: null };

export const init = (dispatch) => {
  initShell(() => dispatch({ type: "CLOSE" }));
};

export const updateState = (event, state) => {
  switch (event.type) {
    case "COMMAND_RAN": {
      // If the script failed, keep showing the last good text.
      if (event.error || !event.output) return state;
      const parsed = parseOutput(event.output);
      setFacts(parseFacts(parsed.data)); // facts about the Mac, for the games
      return { ...state, panels: parsed.panels };
    }
    case "TOGGLE":
      return { ...state, open: state.open === event.id ? null : event.id };
    case "CLOSE":
      return state.open === null ? state : { ...state, open: null };
    default:
      return state;
  }
};

// The column as it should be drawn. A piece with a "ref" is handed its box
// on the page when the box is made, and null when it is taken away: that is
// how a game, the decorations and the crew are started and stopped. The
// same function is given every time, so a redraw never restarts them.
export const view = (state, dispatch) =>
  h("div", { className: "arcade-root" },
    PANELS.map((panel) => {
      const text = panel.local ? panelText() : state.panels[panel.id] || { label: panel.label, value: "", body: "" };
      const isOpen = state.open === panel.id;
      return h("div", { className: "panel", key: panel.id },
        h("pre", null,
          titleText(text.label, text.value),
          h("span", { className: "toggle", onClick: () => dispatch({ type: "TOGGLE", id: panel.id }) }, isOpen ? "-" : "+")),
        h("pre", null, RULE),
        isOpen
          ? h("div", { className: "game", key: "game", ref: gameHost(panel.game) })
          : h("pre", { key: "text" }, text.body));
    }),
    state.open === null ? h("div", { className: "decor", key: "decor", ref: decorHost }) : null,
    h("div", { className: "walker", key: "walker", ref: walkerHost }));
