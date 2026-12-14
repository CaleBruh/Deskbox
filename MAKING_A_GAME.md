# Making a game for Deskbox

A game is one file in `web/arcade/games/`, and its checks are one file in
`tests/games/`. This page says what a game must do. Read one or two of the
existing games before writing a new one: `bat-and-bricks.js` (arcade),
`life-grid.js` (simulation), `pairs.js` (memory), `sliding-tiles.js`
(logic).

## The look

A game is a grid of characters in Menlo 11, the same as the info panels
around it, so an open game still passes for an info box at a glance.

- At most 50 columns and 28 rows (more and the column runs off the
  bottom of the screen with the game open). Use only the rows the game needs.
- Text only. No canvas, images, borders, backgrounds or sound.
- No emojis anywhere: not on screen, not in comments, not in names.
- Every character must be exactly one cell wide in Menlo. Letters, digits,
  common punctuation, box-drawing and block characters are. Many other
  symbols are not: if in doubt, leave it out.
- White is the normal colour and dim (35 percent) is for things that are
  off, empty or in the background. A colour of its own is allowed where it
  carries meaning (a red brick, a yellow sun); look at how
  `bat-and-bricks.js` does it. Never let colour be the only clue: a shape
  or letter must say the same thing.
- Row 0 is the status line: the name in capitals on the left, a value on
  the right. Things to click are words or cells at least 4 characters
  wide; buttons are plain lowercase words on one row.
- Every message must fit its row at its longest. Check the longest case
  (a score of 99999, a level of 999).

## The screen

`createScreen(root, rows)` from `web/arcade/screen.js` gives the grid. Read
the top of that file. In short: `clear()`, `put(col, row, text, dim)`,
`line(row, label, value, dim)`, `meter(row, percent)`,
`area(name, col, row, width, height)`, `button(name, col, row, text, dim)`,
`flush()`, `textAt(row)`, `lookAt(col, row)`,
`onClick(fn(col, row, areaName, event, rect))`,
`onMove(fn(col, row, event, rect))`, `destroy()`, `cols`.

Build the whole picture, then call `flush()` once. Draw at most about 30
times a second.

## What the file hands out

One object, named in camelCase, with:

- `id`: lowercase words joined by dashes, the same as the file name.
- `title`: the name shown in the menu.
- `rows`: how many rows it uses.
- `rules`: the game's rules as plain functions that need no screen
  (starting a run, one step, scoring, winning, losing, reading a save).
  This is what makes the game checkable.
- `start(root)`: restore what was saved, make the screen, draw.
- `stop()`: save everything, including a run in progress, then remove
  every timer and listener. A closed game uses no CPU at all.
- `pause()` and `resume()`: the shell calls `pause` when the player
  switches to another app. Stop the timer and save, leave the picture up
  and say so on screen. Nothing timed may run on while paused. `resume`
  carries on. Coming back must never cost the player a run, a life or
  progress. The shell also closes a game after two minutes without input,
  so the same holds for closing and reopening.
- `key(name)` and, if held keys matter, `keyUp(name)`. The only names that
  ever arrive are `left`, `right`, `up`, `down`, `space`, `enter`, and one
  lowercase letter or digit. There is no Backspace, Tab or Esc for a game:
  Esc closes it. Use the left arrow to rub out. Do not add key listeners
  of your own.
- `peek()`: for the checks. It must give back at least `{ screen, tick }`,
  where `tick()` moves the game on by one step, reading the time from
  `Date.now()`. Add whatever else the checks need (`run`, `view`).

The arrow keys and Space must be enough to play; the mouse is extra, except
in a game that is about pointing.

## Time

- One timer, ticking about every 30 ms, started in `start` and `resume`
  and stopped in `stop` and `pause`. A game with nothing moving needs no
  timer at all.
- Work out each step from the time that really passed,
  `Math.min(100, now - lastTick)`, so a slow moment does not become a jump.
- A key that is held down sends `key` again and again. Count it once until
  `keyUp`, unless the game wants a held key.

## Saving

Use `load(key, fallback)` and `save(key, value)` from
`web/arcade/storage.js`. Name keys after the game and end them `_v1`, for
example `fallingSandBest_v1`. Old or damaged saves must still load: check
every field and give it a default. Never trust a number from a save.

## Chance, and facts about the Mac

- Random numbers come from `web/arcade/random.js`: `seeded(text)` for
  something that must be the same each time, `daily(id)` for a puzzle that
  is the same all day, `fresh()` otherwise. Rules functions take the random
  maker as an argument, so the checks can pass in a seeded one.
- Facts about the Mac come from `facts()` in `web/arcade/desktop.js`: the
  weather, the charger, how busy it is, the biggest files and the busiest
  programs. Any of them can be missing; the game must still work.
- A game never runs a command, reads a file or uses the network itself.

## Its own work

Deskbox games are their own. A game may be of a well-known kind (a maze, a
brick breaker, a number grid), but it must not copy a particular existing
game: not its name, its characters, its levels, its words or its look.
Levels, pictures and word lists are made here.

## The checks

Write `tests/games/<id>.js`. `tests/games/_example.js.txt` shows the shape
and `tests/game.js` lists what it is given. Run one game's checks with:

```
node --experimental-vm-modules --no-warnings tests/game.js <id>
```

Check at least:

- the rules: a new run, a step, scoring, winning and losing, each edge;
- a "test player" that plays by the rules alone and shows the game can be
  won, or lasts a sensible time, and how long that takes;
- for a puzzle: that every puzzle given can be solved (write a solver);
- the screen: the right number of rows, no row over 50 columns, the status
  line, the longest messages;
- every key, and the mouse where it is used;
- pause, a long pause, and pause then close then reopen: nothing lost and
  nothing moved on;
- saving: a best score and a run in progress come back; a damaged save
  does no harm;
- that `stop` leaves nothing running.

Then add the game to its menu in `web/arcade/games/index.js` and run
everything with `zsh tests/run.sh`.
