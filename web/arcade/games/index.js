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
import { forestFire } from "./forest-fire.js";
import { solarSystem } from "./solar-system.js";
import { flock } from "./flock.js";
import { grassRabbitsFoxes } from "./grass-rabbits-foxes.js";
import { rippleTank } from "./ripple-tank.js";
import { fireworks } from "./fireworks.js";
import { seenOrNew } from "./seen-or-new.js";
import { repeatThePattern } from "./repeat-the-pattern.js";
import { backwardsDigits } from "./backwards-digits.js";
import { whatChanged } from "./what-changed.js";
import { twoBack } from "./two-back.js";
import { pathRecall } from "./path-recall.js";
import { colourOrder } from "./colour-order.js";
import { runningTotal } from "./running-total.js";
import { shuffledBoxes } from "./shuffled-boxes.js";
import { smallNumberGrid } from "./small-number-grid.js";
import { pictureGrid } from "./picture-grid.js";
import { bridges } from "./bridges.js";
import { cratePusher } from "./crate-pusher.js";
import { pipes } from "./pipes.js";
import { lightTheRoom } from "./light-the-room.js";
import { mineField } from "./mine-field.js";
import { doublingTiles } from "./doubling-tiles.js";
import { wordBreaker } from "./word-breaker.js";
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
    { game: forestFire, about: "trees grow, lightning, fires spread" },
    { game: solarSystem, about: "planets and moons on their orbits" },
    { game: flock, about: "birds that fly together by three rules" },
    { game: grassRabbitsFoxes, about: "who eats whom, in balance" },
    { game: rippleTank, about: "drop stones, watch the waves meet" },
    { game: fireworks, about: "launch rockets into the night" },
  ] }),
  memory: makeCategory({ id: "memory", title: "MEMORY GAMES", entries: [
    { game: numberRecall, about: "remember where the numbers were" },
    { game: pairs, about: "find the matching pairs of cards" },
    { game: seenOrNew, about: "have you seen this word before" },
    { game: repeatThePattern, about: "copy a growing sequence" },
    { game: backwardsDigits, about: "type the digits in reverse" },
    { game: whatChanged, about: "spot the one symbol that changed" },
    { game: twoBack, about: "say when a letter matches two back" },
    { game: pathRecall, about: "walk the path you were shown" },
    { game: colourOrder, about: "rebuild a row of colours" },
    { game: runningTotal, about: "keep a running sum in your head" },
    { game: shuffledBoxes, about: "follow the box with the dot" },
  ] }),
  logic: makeCategory({ id: "logic", title: "LOGIC PUZZLES", entries: [
    { game: lightsOut, about: "switch every light off" },
    { game: slidingTiles, about: "slide the numbers into order" },
    { game: smallNumberGrid, about: "1 to 6 in every row and box" },
    { game: pictureGrid, about: "fill the grid to find a picture" },
    { game: bridges, about: "join every island with bridges" },
    { game: cratePusher, about: "push every crate onto a spot" },
    { game: pipes, about: "turn the pieces so every pipe joins up" },
    { game: lightTheRoom, about: "place lamps so every cell is lit" },
    { game: mineField, about: "uncover the field, avoid the mines" },
    { game: doublingTiles, about: "slide and join equal numbers" },
    { game: wordBreaker, about: "find a hidden word in eight tries" },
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
  "forest-fire":     forestFire,
  "solar-system":    solarSystem,
  "flock":           flock,
  "grass-rabbits-foxes": grassRabbitsFoxes,
  "ripple-tank":     rippleTank,
  "fireworks":       fireworks,
  "seen-or-new":     seenOrNew,
  "repeat-the-pattern": repeatThePattern,
  "backwards-digits": backwardsDigits,
  "what-changed":    whatChanged,
  "two-back":        twoBack,
  "path-recall":     pathRecall,
  "colour-order":    colourOrder,
  "running-total":   runningTotal,
  "shuffled-boxes":  shuffledBoxes,
  "small-number-grid": smallNumberGrid,
  "picture-grid":    pictureGrid,
  "bridges":         bridges,
  "crate-pusher":    cratePusher,
  "pipes":           pipes,
  "light-the-room":  lightTheRoom,
  "mine-field":      mineField,
  "doubling-tiles":  doublingTiles,
  "word-breaker":    wordBreaker,
  "number-recall":   numberRecall,
  "pairs":           pairs,
  "lights-out":      lightsOut,
  "sliding-tiles":   slidingTiles,
};
