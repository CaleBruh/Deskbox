// The list of games.
//
// The first five panels each open a menu of games of one kind (see
// category.js). The sixth opens BENCHMARKS, which has a menu of its own.
// To add a game: write its file, import it here, and add it to its menu.
import { placeholder } from "./placeholder.js";
import { makeCategory } from "./category.js";
import { deskPlant } from "./desk-plant.js";
import { deskPet } from "./desk-pet.js";
import { nightSky } from "./night-sky.js";
import { pretendMarket } from "./pretend-market.js";
import { mineShaft } from "./mine-shaft.js";
import { spaceStation } from "./space-station.js";
import { beeHive } from "./bee-hive.js";
import { lemonadeStand } from "./lemonade-stand.js";
import { wizardsTower } from "./wizards-tower.js";
import { tinyFarm } from "./tiny-farm.js";
import { diskMiner } from "./disk-miner.js";
import { asteroidDodger } from "./asteroid-dodger.js";
import { growingWorm } from "./growing-worm.js";
import { caveFlyer } from "./cave-flyer.js";
import { lander } from "./lander.js";
import { batAndBricks } from "./bat-and-bricks.js";
import { antFarm } from "./ant-farm.js";
import { lifeGrid } from "./life-grid.js";
import { processPatrol } from "./process-patrol.js";
import { dungeon } from "./dungeon.js";
import { dailyMaze } from "./daily-maze.js";
import { fallingWords } from "./falling-words.js";
import { starShooter } from "./star-shooter.js";
import { meteorDefence } from "./meteor-defence.js";
import { fallingSand } from "./falling-sand.js";
import { weatherBox } from "./weather-box.js";
import { tankKeeper } from "./tank-keeper.js";
import { numberRecall } from "./number-recall.js";
import { pairs } from "./pairs.js";
import { lightsOut } from "./lights-out.js";
import { slidingTiles } from "./sliding-tiles.js";
import { benchmarks } from "./benchmarks.js";

// Kept for the tests, which use it to try out opening, closing and keys.
export { placeholder, makeCategory };

// The five kinds of game, in the order of the panels they hide behind. The
// game that was there first comes first in each list.
export const CATEGORIES = {
  idle: makeCategory({ id: "idle", title: "IDLE GAMES", entries: [
    { game: deskPlant, about: "water a plant and watch it grow" },
    { game: deskPet, about: "a small creature to look after" },
    { game: nightSky, about: "collect the constellations" },
    { game: pretendMarket, about: "buy low, sell high, play coins" },
    { game: mineShaft, about: "dig down, find ore, hire diggers" },
    { game: spaceStation, about: "modules for power, air, science" },
    { game: beeHive, about: "bees fill the comb while you are away" },
    { game: lemonadeStand, about: "set a price; real weather" },
    { game: wizardsTower, about: "brew potions in real time" },
    { game: tinyFarm, about: "crops ripen in real hours" },
    { game: diskMiner, about: "runs on this Mac's real numbers" },
  ] }),
  arcade: makeCategory({ id: "arcade", title: "ARCADE GAMES", entries: [
    { game: asteroidDodger, about: "dodge your own falling files" },
    { game: growingWorm, about: "eat, grow, do not bite yourself" },
    { game: caveFlyer, about: "hold Space to rise through a cave" },
    { game: lander, about: "land gently before the fuel is gone" },
    { game: batAndBricks, about: "bounce a ball to break the bricks" },
    { game: processPatrol, about: "catch runaway programs in time" },
    { game: dungeon, about: "explore caves, fight, find the stairs" },
    { game: dailyMaze, about: "one maze a day, against the clock" },
    { game: fallingWords, about: "type the words before they land" },
    { game: starShooter, about: "shoot the shapes, dodge the sparks" },
    { game: meteorDefence, about: "burst the meteors, save the huts" },
  ] }),
  sim: makeCategory({ id: "sim", title: "SIMULATIONS", entries: [
    { game: antFarm, about: "ants, food and scent trails" },
    { game: lifeGrid, about: "cells that live and die by rule" },
    { game: fallingSand, about: "pour sand, water and stone" },
    { game: weatherBox, about: "a tiny landscape, the real weather" },
    { game: tankKeeper, about: "feed, breed and sell text fish" },
  ] }),
  memory: makeCategory({ id: "memory", title: "MEMORY GAMES", entries: [
    { game: numberRecall, about: "remember where the numbers were" },
    { game: pairs, about: "find the matching pairs of cards" },
  ] }),
  logic: makeCategory({ id: "logic", title: "LOGIC PUZZLES", entries: [
    { game: lightsOut, about: "switch every light off" },
    { game: slidingTiles, about: "slide the numbers into order" },
  ] }),
};

// Everything that can be started, by name: the five menus, BENCHMARKS, and
// each game on its own.
export const GAMES = {
  ...CATEGORIES,
  "benchmarks":      benchmarks,
  "desk-plant":      deskPlant,
  "desk-pet":        deskPet,
  "night-sky":       nightSky,
  "pretend-market":  pretendMarket,
  "mine-shaft":      mineShaft,
  "space-station":   spaceStation,
  "bee-hive":        beeHive,
  "lemonade-stand":  lemonadeStand,
  "wizards-tower":   wizardsTower,
  "tiny-farm":       tinyFarm,
  "disk-miner":      diskMiner,
  "asteroid-dodger": asteroidDodger,
  "growing-worm":    growingWorm,
  "cave-flyer":      caveFlyer,
  "lander":          lander,
  "bat-and-bricks":  batAndBricks,
  "ant-farm":        antFarm,
  "life-grid":       lifeGrid,
  "process-patrol":  processPatrol,
  "dungeon":         dungeon,
  "daily-maze":      dailyMaze,
  "falling-words":   fallingWords,
  "star-shooter":    starShooter,
  "meteor-defence":  meteorDefence,
  "falling-sand":    fallingSand,
  "weather-box":     weatherBox,
  "tank-keeper":     tankKeeper,
  "number-recall":   numberRecall,
  "pairs":           pairs,
  "lights-out":      lightsOut,
  "sliding-tiles":   slidingTiles,
};
