// Desk Plant: an idle clicker made of text.
//
// Water the plant to collect drops, spend drops on upgrades, and watch it
// grow through 9 stages. It keeps growing while the game is closed.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { facts } from "../desktop.js";
import { fresh } from "../random.js";
import { TYPE_IDS, plantArt, stageName } from "./desk-plant-art.js";

const SAVE = "deskPlantSave_v1"; // the same name the old game used

// ------------------------------------------------------------------ rules

// Total drops ever collected needed to reach each stage. Same as the old game.
const STAGE_AT = [0, 30, 250, 1500, 8000, 40000, 250000, 2000000, 20000000];

// The four upgrades. Same prices and effects as the old game.
const UPGRADES = [
  { id: "can",  name: "Bigger Can", does: "+1 drop per click", base: 15,   mult: 1.5 },
  { id: "spr",  name: "Sprinkler",  does: "+1 drop / sec",     base: 50,   mult: 1.6 },
  { id: "lamp", name: "Sun Lamp",   does: "+8 drops / sec",    base: 600,  mult: 1.7 },
  { id: "fert", name: "Fertilizer", does: "x2 everything",     base: 5000, mult: 6 },
];

const AWAY_CAP = 8 * 3600;   // growth while closed counts for at most 8 hours
const SEED_BONUS = 0.25;     // each seed adds 25% to everything, forever
const REPLANT_STAGE = 5;     // replanting is offered from Young Tree onward

// A brand new game.
function blank(now) {
  return {
    drops: 0, total: 0, can: 0, spr: 0, lamp: 0, fert: 0, last: now,
    // New in the remake. Old saves do not have these, so they get defaults.
    seeds: 0, replants: 0, plant: "tree", unlocked: ["tree"],
  };
}

// Tidy up whatever was saved so the rest of the game can trust it.
function normalise(saved, now) {
  const s = Object.assign(blank(now), saved && typeof saved === "object" ? saved : {});
  ["drops", "total", "can", "spr", "lamp", "fert", "seeds", "replants"].forEach((k) => {
    s[k] = Number.isFinite(s[k]) && s[k] > 0 ? s[k] : 0;
  });
  ["can", "spr", "lamp", "fert", "seeds", "replants"].forEach((k) => { s[k] = Math.floor(s[k]); });
  if (!Number.isFinite(s.last)) s.last = now;
  if (!Array.isArray(s.unlocked)) s.unlocked = [];
  s.unlocked = TYPE_IDS.filter((id) => id === "tree" || s.unlocked.includes(id));
  if (!s.unlocked.includes(s.plant)) s.plant = "tree";
  return s;
}

// env is what the Mac says right now: { weather, charger }. Either can be
// missing, and then it gives no bonus.
function boost(s, env) {
  const charger = env && env.charger === true ? 1.1 : 1;
  return Math.pow(2, s.fert) * (1 + SEED_BONUS * s.seeds) * charger;
}
function perClick(s, env) {
  return (1 + s.can) * boost(s, env);
}
function perSec(s, env) {
  const rain = env && env.weather === "rain" ? 1.5 : 1; // rain helps the sprinkler
  const sun = env && env.weather === "sun" ? 1.5 : 1;   // sun helps the lamp
  return (s.spr * rain + 8 * s.lamp * sun) * boost(s, env);
}
function cost(s, upgrade) {
  return Math.floor(upgrade.base * Math.pow(upgrade.mult, s[upgrade.id]));
}
function stageIndex(total) {
  let i = 0;
  while (i + 1 < STAGE_AT.length && total >= STAGE_AT[i + 1]) i++;
  return i;
}
// How far from this stage to the next, 0 to 100. The last stage is always 100.
function stagePercent(total) {
  const i = stageIndex(total);
  if (i + 1 >= STAGE_AT.length) return 100;
  return Math.min(100, ((total - STAGE_AT[i]) / (STAGE_AT[i + 1] - STAGE_AT[i])) * 100);
}

// 1234 -> "1.23K". Same as the old game.
function fmt(n) {
  if (n < 1000) return String(Math.floor(n));
  const units = ["K", "M", "B", "T"];
  let u = -1;
  while (n >= 1000 && u < units.length - 1) { n /= 1000; u++; }
  return n.toFixed(n < 10 ? 2 : 1) + units[u];
}

function add(s, amount) {
  s.drops += amount;
  s.total += amount;
}

// Growth for the time the game was closed. The weather and charger are not
// counted, because nobody knows what they were while it was closed.
function awayGain(s, now) {
  const seconds = Math.max(0, Math.min((now - s.last) / 1000, AWAY_CAP));
  return { seconds, drops: perSec(s, null) * seconds };
}

// Buy one of an upgrade. Gives false if there are not enough drops.
function buy(s, upgrade) {
  const price = cost(s, upgrade);
  if (s.drops < price) return false;
  s.drops -= price;
  s[upgrade.id]++;
  return true;
}

// The golden drop is worth 5 minutes of growth, and never less than 25 clicks.
function goldenBonus(s, env) {
  return Math.max(perSec(s, env) * 300, perClick(s, env) * 25);
}

// Replanting: how many seeds it would give right now (0 if not allowed yet).
function seedsFor(total) {
  const stage = stageIndex(total);
  return stage < REPLANT_STAGE ? 0 : stage - REPLANT_STAGE + 1;
}
// The plant type that the next replant will unlock, or null if all are open.
function nextUnlock(s) {
  return TYPE_IDS.find((id) => !s.unlocked.includes(id)) || null;
}
// The types that could be grown after replanting now.
function replantChoices(s) {
  const next = nextUnlock(s);
  return next ? s.unlocked.concat([next]) : s.unlocked.slice();
}
// Start over with seeds. Gives false if it is not allowed, or the type
// asked for is not one of the choices.
function replant(s, typeId, now) {
  const seeds = seedsFor(s.total);
  if (seeds === 0 || !replantChoices(s).includes(typeId)) return false;
  const unlocked = replantChoices(s);
  Object.assign(s, blank(now), {
    seeds: s.seeds + seeds,
    replants: s.replants + 1,
    unlocked: TYPE_IDS.filter((id) => unlocked.includes(id)),
    plant: typeId,
  });
  return true;
}

// The bonuses that are active, as short text for one line.
function bonusText(s, env) {
  const parts = [];
  if (s.seeds > 0) parts.push("seeds +" + Math.round(SEED_BONUS * s.seeds * 100) + "%");
  if (env && env.charger === true) parts.push("charger +10%");
  if (env && env.weather === "rain" && s.spr > 0) parts.push("rain: sprinkler x1.5");
  if (env && env.weather === "sun" && s.lamp > 0) parts.push("sun: lamp x1.5");
  return parts.length ? parts.join(", ") : "none";
}

function awayText(seconds) {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? h + "h " + String(m).padStart(2, "0") + "m" : m + "m";
}

export const rules = {
  STAGE_AT, UPGRADES, AWAY_CAP, blank, normalise, boost, perClick, perSec, cost,
  stageIndex, stagePercent, fmt, add, awayGain, buy, goldenBonus, seedsFor,
  nextUnlock, replantChoices, replant, bonusText, awayText,
};

// ------------------------------------------------------------ the screen

// Which row of the grid each thing is on.
const ROWS = 27;
const ROW_DROPS = 0, ROW_RATE = 1, ROW_BONUS = 2, ROW_AWAY = 3;
const PLANT_TOP = 4, PLANT_BOTTOM = 16;      // the plant sits on row 16
const ROW_STAGE = 17, ROW_METER = 18;
const ROW_UPGRADES = 20;                     // four rows: 20 to 23
const ROW_BUTTONS = 25, ROW_CHOOSER = 26;

let screen = null;
let S = null;            // the save
let timer = null;
let rng = null;

// Things that are only about this moment and are not saved.
let view = null;
function freshView(now) {
  return {
    lastTick: now, lastSave: now,
    away: null, awayUntil: 0,          // the "while away" line
    pop: "", popUntil: 0,              // "+72" after watering
    golden: null, nextGolden: 0,       // the golden drop
    picked: 0,                         // which thing the arrow keys are on
    chooser: null,                     // the replant choice, when open
    resetUntil: 0,                     // "click again" for reset
    paused: false,                     // true while you are away from the desktop
  };
}

const env = () => facts();

// What the arrow keys can land on: the plant, the four upgrades, and the
// two buttons.
const PICKS = ["plant", "up:can", "up:spr", "up:lamp", "up:fert", "replant", "reset"];

function scheduleGolden(now) {
  view.nextGolden = now + 30000 + rng.int(60001); // 30 to 90 seconds from now
}

function water(now) {
  if (view.golden) { grabGolden(now); return; }
  const gain = perClick(S, env());
  add(S, gain);
  view.pop = "+" + fmt(gain);
  view.popUntil = now + 500;
}

function grabGolden(now) {
  const gain = goldenBonus(S, env());
  add(S, gain);
  view.golden = null;
  view.pop = "golden drop  +" + fmt(gain);
  view.popUntil = now + 2500;
  scheduleGolden(now);
}

function act(name, now) {
  if (!name) return;
  if (view.chooser) {
    if (name.startsWith("type:")) {
      replant(S, name.slice(5), now);
      view.chooser = null;
      save(SAVE, S);
    } else if (name === "cancel") {
      view.chooser = null;
    }
    return;
  }
  if (name === "golden") grabGolden(now);
  else if (name === "plant") water(now);
  else if (name.startsWith("up:")) buy(S, UPGRADES.find((u) => u.id === name.slice(3)));
  else if (name === "replant") {
    if (seedsFor(S.total) > 0) view.chooser = { choices: replantChoices(S), at: 0 };
  } else if (name === "reset") {
    if (now < view.resetUntil) {
      S = blank(now);
      view.resetUntil = 0;
      save(SAVE, S);
    } else {
      view.resetUntil = now + 3000;
    }
  }
}

function tick() {
  const now = Date.now();
  const seconds = Math.max(0, (now - view.lastTick) / 1000);
  view.lastTick = now;
  add(S, perSec(S, env()) * seconds);

  if (view.golden && now >= view.golden.until) {
    view.golden = null;
    scheduleGolden(now);
  } else if (!view.golden && now >= view.nextGolden) {
    view.golden = { col: 2 + rng.int(43), row: PLANT_TOP + 1 + rng.int(9), until: now + 6000 };
  }
  if (now - view.lastSave >= 5000) {
    S.last = now;
    save(SAVE, S);
    view.lastSave = now;
  }
  draw(now);
}

function draw(now) {
  if (!screen) return;
  const e = env();
  screen.clear();

  screen.line(ROW_DROPS, "DROPS", fmt(S.drops));
  screen.line(ROW_RATE, "RATE", fmt(perClick(S, e)) + " per click   " + fmt(perSec(S, e)) + " per sec");
  screen.line(ROW_BONUS, "BONUS", bonusText(S, e));
  if (view.paused) screen.line(ROW_AWAY, "PAUSED", "until you are back on the desktop");
  else if (now < view.popUntil) screen.line(ROW_AWAY, "", view.pop);
  else if (view.away && now < view.awayUntil) {
    screen.line(ROW_AWAY, "WHILE AWAY", "+" + fmt(view.away.drops) + " in " + awayText(view.away.seconds));
  }

  // The plant, centred, standing on its bottom row. The top third sways.
  const stage = stageIndex(S.total);
  const lines = plantArt(S.plant, stage);
  const width = Math.max(...lines.map((l) => l.length));
  const left = Math.floor((screen.cols - width) / 2);
  const top = PLANT_BOTTOM - lines.length + 1;
  const sway = [0, 1, 0, -1][Math.floor(now / 1400) % 4];
  const swayRows = stage >= 3 ? Math.ceil(lines.length / 3) : 0;
  lines.forEach((text, i) => {
    const shift = i < swayRows ? sway : 0;
    for (let c = 0; c < text.length; c++) {
      if (text[c] !== " ") screen.put(left + c + shift, top + i, text[c], text[c] === "~");
    }
  });
  screen.area("plant", 0, PLANT_TOP, screen.cols, PLANT_BOTTOM - PLANT_TOP + 1);
  if (view.golden) {
    screen.put(view.golden.col, view.golden.row, "[*]");
    screen.area("golden", view.golden.col - 1, view.golden.row - 1, 5, 3);
  }

  const next = stage + 1 < STAGE_AT.length ? "next: " + stageName(S.plant, stage + 1) : "fully grown";
  screen.line(ROW_STAGE, stageName(S.plant, stage).toUpperCase(), next);
  screen.meter(ROW_METER, stagePercent(S.total));

  UPGRADES.forEach((u, i) => {
    const row = ROW_UPGRADES + i;
    const price = cost(S, u);
    const dim = S.drops < price;
    const mark = PICKS[view.picked] === "up:" + u.id ? ">" : String(i + 1);
    screen.put(0, row, mark, dim);
    screen.put(2, row, u.name + (S[u.id] ? " (" + S[u.id] + ")" : ""), dim);
    screen.put(23, row, u.does, dim);
    const text = fmt(price);
    screen.put(screen.cols - text.length, row, text, dim);
    screen.area("up:" + u.id, 0, row, screen.cols);
  });

  // The buttons, or the replant choice when that is open.
  const seeds = seedsFor(S.total);
  const mark = (name) => (PICKS[view.picked] === name ? ">" : " ");
  if (seeds > 0) {
    screen.put(0, ROW_BUTTONS, mark("replant"));
    screen.button("replant", 1, ROW_BUTTONS, "replant");
    screen.put(10, ROW_BUTTONS, "for +" + seeds + (seeds === 1 ? " seed" : " seeds"), true);
  } else {
    screen.put(0, ROW_BUTTONS, mark("replant"), true);
    screen.put(1, ROW_BUTTONS, "replant", true);
    screen.put(10, ROW_BUTTONS, "from " + stageName(S.plant, REPLANT_STAGE), true);
  }
  const resetText = now < view.resetUntil ? "again to wipe it all" : "reset";
  screen.put(screen.cols - resetText.length - 1, ROW_BUTTONS, mark("reset"));
  screen.button("reset", screen.cols - resetText.length, ROW_BUTTONS, resetText, now >= view.resetUntil);

  if (view.chooser) {
    // "next:" and all four types and "cancel" come to 49 characters, so
    // they just fit on one row.
    let col = 0;
    screen.put(col, ROW_CHOOSER, "next:", true);
    col += 6;
    view.chooser.choices.concat(["cancel"]).forEach((choice, i) => {
      const picked = view.chooser.at === i;
      const text = picked ? "[" + choice + "]" : " " + choice + " ";
      screen.put(col, ROW_CHOOSER, text);
      screen.area(choice === "cancel" ? "cancel" : "type:" + choice, col, ROW_CHOOSER, text.length);
      col += text.length + 1;
    });
  }
  screen.flush();
}

export const deskPlant = {
  id: "desk-plant",
  title: "Desk Plant",
  rows: ROWS, // how many rows of text the game uses
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    S = normalise(load(SAVE, null), now);
    view = freshView(now);

    // Growth for the time the game was closed.
    const away = awayGain(S, now);
    if (away.drops > 0) {
      add(S, away.drops);
      view.away = away;
      view.awayUntil = now + 30000;
    }
    S.last = now;
    save(SAVE, S);
    scheduleGolden(now);

    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, 100);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) {
      // If it was paused, the time it was paused from still stands.
      if (!view || !view.paused) S.last = Date.now();
      save(SAVE, S);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: stop the clock and keep the picture as it is.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    S.last = now;
    save(SAVE, S);
    view.paused = true;
    view.golden = null;
    draw(now);
  },

  // You are back. The plant grew while you were gone, just as it does
  // while the game is closed.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    const away = awayGain(S, now);
    if (away.drops > 0) {
      add(S, away.drops);
      if (away.seconds >= 60) { view.away = away; view.awayUntil = now + 30000; }
    }
    S.last = now;
    save(SAVE, S);
    view.paused = false;
    view.lastTick = now;
    view.lastSave = now;
    scheduleGolden(now);
    timer = setInterval(tick, 100);
    draw(now);
  },

  // Space waters (or does whatever the arrow keys are on). Up and down move
  // through the upgrades and buttons. 1 to 4 buy an upgrade. R opens replant.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    if (view.chooser) {
      const last = view.chooser.choices.length; // "cancel" sits after the types
      if (name === "left") view.chooser.at = Math.max(0, view.chooser.at - 1);
      else if (name === "right") view.chooser.at = Math.min(last, view.chooser.at + 1);
      else if (name === "space" || name === "enter") {
        act(view.chooser.at === last ? "cancel" : "type:" + view.chooser.choices[view.chooser.at], now);
      }
    } else if (name === "up") view.picked = Math.max(0, view.picked - 1);
    else if (name === "down") view.picked = Math.min(PICKS.length - 1, view.picked + 1);
    else if (name === "space" || name === "enter") act(PICKS[view.picked], now);
    else if (name >= "1" && name <= "4") act("up:" + UPGRADES[Number(name) - 1].id, now);
    else if (name === "r") act("replant", now);
    else if (name === "g" && view.golden) act("golden", now);
    draw(now);
  },

  // Used by the tests to look inside.
  art: { TYPE_IDS, plantArt, stageName },
  peek: () => ({ S, view, screen, tick, timer }),
};
