# Deskbox: everything it does

A tour of every feature, written from the code as it is now (December 2026).

---

## 1. What Deskbox is

Deskbox is a small Mac app of your own. It draws text widgets and text
games straight onto your desktop, in the same plain white Menlo text
everywhere. It replaced GeekTool and Übersicht: both of those can stay
closed now.

- It covers the whole desktop with one see-through window that sits just
  **below** every ordinary window, so your apps always stay on top.
- It is on every desktop space.
- Clicks only stop at Deskbox where it has drawn something you can use
  (the games column). Everywhere else your clicks go straight through to
  the desktop and its icons, as if Deskbox was not there.
- It has no Dock icon. Its only sign is the small four-squares icon in the
  menu bar.
- It is on GitHub at https://github.com/CaleBruh/Deskbox (MIT licence,
  "the Deskbox contributors").

---

## 2. The desktop at a glance (Classic setup)

```
 +-------------+ +-------------+ +-------------+ +-------------+
 | CPU         | | Weather     | | System      | | TODAY     + |
 | Memory      | |             | | Agents      | | DOWNLOADS + |
 | Disk        | | Forecast    | | Storage     | | PROCESSES + |
 | Battery     | | Clocks      | |             | | CALENDAR  + |
 | Status      | | Markets     | |             | | SWITCHES  + |
 | History     | | Documents   | | Big Files   | | BENCHMARKS+ |
 | Network     | |             | |             | |  big clock  |
 | Latency     | |             | |             | |  the house  |
 +-------------+ +-------------+ +-------------+ +-------------+
 | Sessions (one long line)                    |
 +---------------------------------------------+
```

Three stacks of plain text panels on the left, and on the right the
**games column**: six info panels that each hide games, then a big clock,
and under it the crew's house hanging on ropes.

---

## 3. The 18 plain text panels

Each one runs a small script every so often and shows what it printed. If a
script fails, the last good text stays. They cannot be clicked.

| Panel | What it shows | Updates every |
|---|---|---|
| CPU | how busy the processor is | 5 s |
| Memory | memory in use | 10 s |
| Disk | how full the disk is | 5 min |
| Battery | charge, how fast it drains, when it will run out, health, low power | 1 min |
| Status | a watchlist of background programs that tend to run hot ("all clear" when none are) | 10 s |
| History | small graphs over time of battery, load, memory and free disk | 1 min |
| Network | Wi-Fi name, local and public address, speed in and out | 5 s |
| Latency | how quickly the internet answers, with a small graph | 1 min |
| Weather | the weather now, for your place | 15 min |
| Forecast | the days ahead | 15 min |
| Clocks | the time in other cities | 30 s |
| Markets | share prices | 10 min |
| Documents | recently changed documents | 5 min |
| System | facts about this Mac | 1 hour |
| Agents | what starts at login, and whether it is loaded | 10 min |
| Storage | where the disk space goes | 30 min |
| Big Files | the largest files | 30 min |
| Sessions | who is logged in | 2 min |

---

## 4. The games column

Six panels that look like ordinary info panels. Each has a small **+** at
the end of its title line. Click the **+** and the panel's text is replaced
by a menu of games. Click **-** (or press Esc) to bring the text back.

| Panel | Shows when closed | Hides |
|---|---|---|
| TODAY | how far through the day, week and year you are | Idle games (11) |
| DOWNLOADS | the five newest things in Downloads | Arcade games (11) |
| PROCESSES | the busiest programs | Simulations (11) |
| CALENDAR | this month, today in [brackets] | Memory games (11) |
| SWITCHES | Wi-Fi, Bluetooth, dark mode, low power, charger: on or off | Logic puzzles (11) |
| BENCHMARKS | your best scores in the six tests | the six tests |

So from a distance it always looks like a column of system figures. A game
only shows while you have it open.

### How the games behave (all of them)

- **Choosing a game:** in a menu, arrow keys then Space or Enter, or click it.
- **Keys** go to the open game. Esc closes it and brings back the panel
  text.
- **Pausing by itself:** while a game is open, Deskbox checks once a second
  which app is in front. If you switch to another app (a browser, say), the
  game pauses, and carries on when you come back to the desktop.
- **Closing by itself:** a game left with no clicks, mouse movement or keys
  for **2 minutes** closes, so it never runs unseen.
- **A closed game uses nothing:** no timers, no power.
- **Saving:** every game remembers its progress and best scores. Saves are
  kept in the page's storage and also copied to a file
  (`~/Library/Application Support/Deskbox/saves/arcade-saves.json`), so if
  one is ever wiped they come back from the other.
- While a game is open the big clock and the house step aside to make room,
  and come back when it closes.

---

## 5. All the games: 55 in five menus, plus 6 tests

### Idle games (behind TODAY): they carry on while you are away
1. **Desk Plant**: water a plant and watch it grow.
2. **Desk Pet**: a small creature to look after.
3. **Night Sky**: collect the constellations.
4. **Pretend Market**: buy low, sell high, with play coins only (never real
   money).
5. **Mine Shaft**: dig down, find ore, hire diggers.
6. **Space Station**: build modules for power, air and science.
7. **Bee Hive**: bees fill the comb while you are away.
8. **Lemonade Stand**: set a price; sales depend on your real weather.
9. **Wizard's Tower**: brew potions in real time.
10. **Tiny Farm**: crops ripen in real hours.
11. **Disk Miner**: runs on this Mac's real numbers (uptime, load, disk).

### Arcade games (behind DOWNLOADS)
1. **Asteroid Dodger**: steer a ship along the bottom and dodge falling
   rocks, which are the largest files on this Mac drawn as their sizes
   (10.0G, 752M). The score is how long you last.
2. **Growing Worm**: eat, grow, and do not bite yourself.
3. **Cave Flyer**: hold Space to rise through a cave.
4. **Lander**: land gently before the fuel runs out.
5. **Bat and Bricks**: bounce a ball to break the bricks.
6. **Process Patrol**: your real busiest programs in a table; one is
   a runaway whose CPU climbs and that hops rows. Pick it before it
   escapes. Up/down or W/S and Space, or click a row. Wrong picks cost
   points; three escapes end the run; decoys from level 2.
7. **Dungeon**: explore caves floor by floor. Arrows or WASD walk
   (walk into a creature to fight it), Space drinks a potion, Enter takes
   the stairs; click to step towards a place. Eight creatures of its own,
   from the glow grub to the cave giant.
8. **Daily Maze**: one maze a day, the same all day, against the
   clock. Arrows or WASD (hold to slide along corridors), R restarts. Keeps
   your best time today and how many days in a row you finished. P for a
   practice maze.
9. **Falling Words**: words drift down; type them before they land.
   Shows your typing speed. Left arrow lets go of the word you started.
10. **Star Shooter**: waves of shapes in formation; left/right
    move, Space fires. Shell shapes take two hits; a giant every third wave
    (beating it gives back a lost ship). The ship also follows the mouse.
11. **Meteor Defence**: meteors fall on six huts; click where to
    burst them (or aim with arrows and Space). Limited shots per wave;
    splitting meteors from wave 3; one hut rebuilt every third wave.

### Simulations (behind PROCESSES)
1. **Ant Farm**: ants, food and scent trails.
2. **Life Grid**: cells that live and die by a rule.
3. **Falling Sand**: pour sand, water and stone, or rub out. Keys 1
   to 4 pick, arrows and Space pour, C clears (press again to bring it
   back), R rain, B big brush. Drag with the mouse to draw.
4. **Weather Box**: a tiny landscape showing your real weather (rain,
   snow, storm, cloud, clear, fog, day and night), with snow that settles and
   melts. Keys 1 to 5 try other weather, 0 goes back to the real one, Space
   sends a gust.
5. **Tank Keeper**: four kinds of text fish. Feed (F), buy (A), sell
   (S), clean (C). Fish grow over real hours, have young, and earn shells;
   the water clouds over. Nothing ever dies.
6. **Forest Fire**: trees sprout on bare ground and grow; lightning
   strikes now and then; a burning tree sets its neighbours alight, leaves
   ash, and the ash turns back to ground. The wind leans the fire one way.
   Nobody wins or loses. Click a tree (or Space) to strike it; up/down
   change how fast trees grow, left/right how often lightning strikes; W
   turns the wind, P plants, C clears. Shows the biggest fire so far.
7. **Solar System**: a sun with planets on their own orbits (close
   ones fast, far ones slow) and moons circling the planets. A or P adds a
   planet, M a moon, X or R removes; left/right pick a planet; up/down
   speed time up or slow it; Space stops and starts time. Buttons for all.
8. **Flock**: about thirty birds, each an arrow pointing the way it
   flies, following three rules: keep apart, fly the same way, stay
   together. Flocks form, split and join. Your pointer is a hawk they flee
   from; a click (or Enter) scatters seed they come down to. Up/down pick a
   setting (number of birds or a rule's strength), left/right change it, R
   shuffles, Space stops and starts.
9. **Grass, Rabbits, Foxes**: grass grows, rabbits eat it, foxes eat
   rabbits they can see (a rabbit in grass is hidden). The numbers rise and
   fall in waves; history lines show them over time. You watch and stir: R
   adds rabbits, F adds foxes, up/down or 1 to the last digit set the speed,
   N starts a new meadow.
10. **Ripple Tank**: water seen from above. Click to drop a pebble;
    rings spread, bounce off the sides and walls, cross and die away. W
    builds walls at the cursor, R lets it rain, C calms the water, X clears,
    L and M (or the digits) set how fast waves die down; arrows move a
    cursor and Space drops a pebble there.
11. **Fireworks**: click anywhere in the sky; a rocket climbs from
    the ground below and bursts at that height. Five kinds of burst (ring,
    ball, willow, crackle, twin), picked with the digit keys or buttons. S
    starts or stops a show that fires by itself, F fires a finale. Arrows
    and Space aim and fire without the mouse. Counts how many you fired
    today.

### Memory games (behind CALENDAR)
1. **Number Recall**: remember where the numbers were.
2. **Pairs**: find the matching pairs of cards.
3. **Seen or New**: ordinary words appear one at a time, about 40 in
   100 of them repeats; say whether each has appeared before in this run.
   Left or N for new, right or S for seen, or click. Three wrong answers end
   the run; the score is the number right, with your streak shown.
4. **Repeat the Pattern**: four big arrow-shaped pads light up one at
   a time; repeat the order with the arrow keys or by clicking the pads.
   Each round adds a step and the showing gets a little quicker. A wrong pad
   ends the run.
5. **Backwards Digits**: digits are shown one at a time in big
   numbers, then hidden; type them in reverse order (left arrow rubs out,
   Enter answers, or click the digit buttons). Starts at 3 digits; a right
   answer adds one; two misses in a row at one length end the run.
6. **What Changed**: a grid of symbols is shown, hidden for a moment,
   then shown again with exactly one symbol changed. Click it, or move with
   the arrows and press Space. Grids grow from 4 by 3 to 8 by 5, then the
   showing gets shorter. Three misses end the run. Look-alikes (O and 0, l
   and 1) are never swapped.
7. **Two Back**: big block letters appear every 2.5 seconds; press
   Space (or click match) when a letter is the same as the one two before.
   25 letters a round, 8 matches. Hits, misses and false alarms are counted;
   90 percent or more offers three back, then four, then five; below 80
   percent drops back a level.
8. **Path Recall**: a path is walked one step at a time across a grid
   of dots, then hidden; walk it again from S with the arrow keys or by
   clicking the next dot. Starts at 4 steps on 5 by 5 dots and grows; a
   wrong step shows the true path; two misses in a row end the run.
9. **Colour Order**: a row of coloured blocks, each with its letter
   on it so colour is never the only clue, is shown and hidden; rebuild it
   from the palette with the digit keys, the arrows and Space, or clicks
   (left arrow or undo takes one back). Starts with 3 blocks of 4 colours,
   up to 9 of 6.
10. **Running Total**: numbers flash up one at a time (+7, -3, later
    x2); keep the total in your head and type it (left arrow rubs out, Enter
    answers, or click digits). The total never goes below 0. Each level
    brings more numbers, bigger ones, a faster pace; three misses end the
    run, and after each answer the whole sum is shown.
11. **Shuffled Boxes**: a dot drops into one of three boxes, the lids
    close, and the boxes slide past each other in pairs. Pick the one with
    the dot (left/right and Space, a digit key, or a click). More swaps,
    faster swaps, then four and five boxes; three misses end the run.

### Logic puzzles (behind SWITCHES)
1. **Lights Out**: switch every light off.
2. **Sliding Tiles**: slide the numbers into order.
3. **Small Number Grid**: fill a 6 by 6 grid so every row, column and
   2 by 3 box holds 1 to 6. Arrows move, 1 to 6 fill, 0 clears, click a
   cell to move there. C (check) marks clashing cells; E, M, H choose easy,
   medium or hard, D today's puzzle, N a new one. Counts solved at each
   level; the clock stops while paused or closed.
4. **Picture Grid**: number clues beside each row and above each
   column give the runs of filled squares; fill squares to reveal one of
   29 pictures of everyday things (named when solved, with your time).
   Arrows move, Space fills, X marks a square surely empty, clicks fill; a
   clue dims when its line is right. N and P go to the next or previous
   picture, F to the first unfinished one, C (pressed twice) clears.
5. **Bridges**: numbered islands; join them with bridges so each has
   as many as its number, at most two between a pair, none crossing, and
   all joined into one group. Arrows move between islands; W A S D (or
   Space then an arrow, or a click on the water between two islands) cycle
   a bridge through none, one, two. 1, 2, 3 choose small, medium or large,
   T today's puzzle, N a new one.
6. **Crate Pusher**: walk the worker with the arrows or W A S D and
   push every crate onto a spot (crates cannot be pulled). U undoes any
   number of moves, R restarts, N and P change level, T switches to today's
   level. 30 levels from 7 to 48 moves at best, plus a daily one; your best
   moves per level are kept.
7. **Pipes**: every pipe piece starts turned at random; turn pieces
   (Space or a click turns the one under the cursor a quarter turn) until
   all join the source with no loose ends. Joined pieces show bright. U
   undo, R restart, S, M, L sizes 5 by 5, 7 by 7, 9 by 7, D daily, N new.
   Turns are compared with the fewest needed.
8. **Light the Room**: place lamps (Space or a click) so every floor
   cell is lit, no lamp shines on another, and each numbered wall has that
   many lamps beside it. X marks "no lamp here", U undo, R clears the room,
   S, M, L sizes, D daily, N new. Lit floor, lamps and clashing lamps each
   have their own shape. Every room can be solved without guessing.
9. **Mine Field**: uncover every cell that is not a mine; a number
   says how many of the eight cells around it are mines. Arrows and Space
   (or a click) uncover, F marks a mine; clicking a number whose mines are
   all marked opens the rest around it. The first move is always safe and
   fields are made so no guessing is needed. 1, 2, 3 choose 9 by 9, 16 by
   10 or 22 by 12; best time for each.
10. **Doubling Tiles**: arrow keys slide every tile; two equal tiles
    that meet join into one of double the value, and a new 2 or 4 appears.
    The game ends when no move is left. U undoes one move; N starts again
    (asks first if you have a score). Bigger tiles get heavier boxes,
    brighter text and their own colours. Keeps your best score and largest
    tile.
11. **Word Breaker**: find a hidden five-letter word in eight tries.
    Type with the letter keys (left arrow rubs out, Enter guesses), or pick
    letters with up/down and Space. Under each letter: a bar for the right
    place, a dot for in the word but elsewhere, nothing for not in it. The
    alphabet below shows what you know. 1 is the daily word, 2 practice.
    Keeps daily words solved, days in a row and a chart of tries.

### Benchmarks (behind BENCHMARKS): six short tests
Aim, code breaker, grid memory, mental arithmetic, reaction time and typing
speed. Each keeps your best score, how many runs you started and finished,
and your last 10 scores. The closed panel lists your bests like system
figures.

---

## 6. The big clock and the hanging house

- Under the panels: the time in big text numbers.
- Under the clock: a two-floor house drawn in text, hanging from a nail on
  two ropes. It sways a little all the time, and more when someone goes in
  or out.
- One wall is cut away so you can see in: stairs on the left, a double door
  upstairs, a single door downstairs, a chalkboard, a table, a bed, and a
  second flight of stairs up to a **hatch** in the flat roof.

---

## 7. The crew: four stick figures who live in the house

All drawn in text, each in its own colour:

```
  Skye     Fern    Custard   Pepper
   o        0        O
  /|\      /|\      /#\        o
   |        |        #        /|\
  / \      / \      / \       J L
 light     green    yellow     red
 blue
```

| | Looks | Like | Weapons |
|---|---|---|---|
| **Skye** | tallest, long legs, small head, bouncing | flying, jumping, acrobatics, pranks | bare hands, boomerang, slingshot, water balloon |
| **Fern** | Skye's twin, egg-shaped head, stands straight | reading, plans on the chalkboard, chess | bow, lasso, net |
| **Custard** | short, solid, big round head | cake, jokes, naps, carrying the others | hammer, bomb, big cage |
| **Pepper** | smallest, big feet, leans forward | running laps, cartwheels, sneaking up | blaster, bazooka, bombs |

### Their life indoors
- Each potters about doing its favourite things, upstairs or down, using
  the stairs.
- Now and then some of them do something together. There are 20 such
  things: cards, arm wrestling, tag, high five, catch, pillow fight, dance,
  piggyback, chat, tug of war, leapfrog, hide and seek, paper-ball fight,
  skipping, story time, rock paper scissors, conga line, play sword fight,
  keep the balloon up, and an exercise class.

### Raids on your mouse pointer
- One to two minutes after Deskbox starts, and then every four to eight
  minutes, they gather at the chalkboard (Fern leads the plan).
- Two or three of them go out of the door, climb onto the roof, and go after
  your pointer with their weapons. Some hit; the lasso, net and big cage
  hold the pointer for a few seconds; Skye's bare hands drag it.
- Every third hit throws your pointer to the bottom left corner.
- After that, or after a minute and a half with no luck, they climb back on
  the roof, go in by the hatch and down the stairs.
- **They really move your pointer**, but carefully: only when it is within
  90 points of where they think it is, never holding it longer than 5
  seconds. Turn this off completely by making an empty file named
  `stickman-mouse-off` in `~/Library/Application Support/Deskbox/saves`.

### Playing with them
- **Give a ride:** click one; it hops on your pointer and rides along. Go
  fast and it throws its arms up. Click more and they stack on shoulders (up
  to all four).
- **End a ride:** shake the mouse side to side to throw them off, or hold
  still 3 seconds and they get off. Parked over the house, they climb in.
- **Carry one:** press and drag; it dangles. Let go to drop, or flick to
  throw.
- **Catch:** get the pointer under one while it falls; it grabs on.
- **Tip the house:** press on the house and drag sideways; it turns on its
  ropes up to 55 degrees, and past 10 degrees they tumble into a heap. Let
  go and it swings back; they get up dizzy.
- **Rock to sleep:** pull the house gently to and fro for about 4 seconds;
  they nod off.
- **Knock:** click the house wall; it shivers, they jump, one asks "who's
  there".
- **Visit:** rest the pointer inside the house; now and then one waves.
- **Tickle:** wiggle the pointer over one indoors; it giggles.
- **High five:** hold the pointer still just above a head.
- **Chase:** draw the pointer slowly along a floor; they run after it.
- **Swoop:** whip the pointer through the house; they duck ("eek!").
- **Wake:** rest the pointer on a sleeper ("huh?").
- **Bounce:** flick upward through one ("boing!").
- **Spin:** circle one about one and a half times ("whoa", dizzy).
- **Wave:** take one out, set it down, stop the pointer beside it ("hi!").
- **Bowl over:** sweep fast through one standing outside ("oof").
- **Shut the hatch:** click the hatch in the roof. It becomes a lid
  (`===`), one says "locked!", and nobody goes out on raids until you click
  it again. It stays shut after a restart.

### How they feel about you
The crew keeps a **mood** from -10 to 10, starting at 0 and drifting back
towards 0 by one point every three minutes.

| Unkind | | Kind | |
|---|---|---|---|
| tipping them over | -3 | rocking them to sleep | +2 |
| shaking one off | -2 | catching a falling one | +2 |
| throwing one | -2 | giving a ride | +1 |
| swooping through | -1 | holding still so a rider can get off | +1 |
| putting a raider back indoors | -1 | tickle, high five | +1 each |
| bowling over a raider | -1 | putting one you took out back | +1 |

- **At -3 or lower they are angry:** "grr!", and within about 15 seconds
  they raid, quicker to strike. Afterwards they calm down.
- **At 3 or higher they are friends:** "friends!", and they come out empty
  handed, say "hi!", walk under your pointer and hop on for rides. They
  never move your real pointer on a friendly visit, and go home after about
  45 seconds.
- With the hatch shut nobody comes out, angry or friendly.

### While a game is open
The house steps aside. Any of the crew who are outside carry on; those
inside wait.

---

## 8. The menu-bar icon

Click the four-squares icon in the menu bar:

- **Settings...** (Cmd-comma): opens the Settings window.
- **Done Rearranging**: only shown while you are rearranging.
- **Reload**: reloads the widgets (useful after changing files).
- **Quit Deskbox**.

---

## 9. The Settings window: where the widgets go

Six small pictures of your screen. Click one and the widgets move there at
once. The one in use has a blue frame.

1. **Classic**: the usual arrangement (picture in section 2).
2. **Mirrored**: the same, flipped left to right; the games column on the
   left side.
3. **Column on the left**: the games column at the left edge, the three
   stacks to its right.
4. **Column between**: one stack, then the games column, then two stacks.
5. **Spread out**: everything spread evenly over the whole width, the games
   column at the right edge.
6. **My own**: your own arrangement.

**Rearrange Widgets...** hides the window, darkens the desktop a little and
puts a dashed box with its name over every widget (all 18 panels and the
games column).

- Drag a box to move that widget.
- Arrow keys nudge the last one you touched by 1 point; with Shift, by 10.
- Press Esc (or Enter, or Done Rearranging in the menu) when finished. The
  Settings window comes back.
- While rearranging, every click goes to Deskbox and keys do not reach the
  games.
- Widgets cannot be dragged off the screen, and panels cannot go below
  the crew's floor.

What you make is always kept as **My own**. If a ready-made setup was in
use, My own starts as a copy of it. If that would replace an arrangement you
already made, it asks first. The five ready-made setups never change.
Everything is saved straight away and comes back after a restart. The crew
climbs on the panels wherever you put them.

---

## 10. Safety and privacy

(The full security check is in `SECURITY_AUDIT_2026-12-14.md`.)

- The page can ask the app to run commands (that is how the panels get
  their text). Only Deskbox's own page may ask; nothing else can.
- The window refuses to show any other page. Files or links dropped on it
  are ignored.
- The page cannot load anything from the internet or send anything to it.
- A command that hangs is stopped after one minute, with anything it
  started. Output is capped at 1 MB.
- Text from the internet (weather, prices, program names) is always shown
  as plain text.
- The only web services used, all over https: wttr.in (weather),
  api.ipify.org (your public address, at most every 15 minutes) and Yahoo
  Finance (share prices). They see your internet address; nothing else is
  sent.
- Deskbox never asks for admin rights. It writes only to its own folder in
  `~/Library/Application Support/Deskbox` and to the Deskbox folder.
- Nothing personal is in the GitHub repository: no name, email, home
  folder, place or token. Commits use GitHub's no-reply address.

---

## 11. Settings you change in files

- **Weather place:** one line such as `Paris` in
  `~/Library/Application Support/Deskbox/weather-place.txt`.
  With no file, the weather service guesses from your internet address.
- **Clocks and markets:** the lists at the top of `scripts/clocks.sh` and
  `scripts/stocks.sh` in the Deskbox folder.
- **Crew moving your real pointer:** the `stickman-mouse-off` file (section
  7).

After changing a file in the Deskbox folder, run `./build.sh` and then
Reload (or quit and reopen).

---

## 12. Where things are

| What | Where |
|---|---|
| The app | `build/Deskbox.app` in the Deskbox folder, after `./build.sh` |
| The code | this folder: `app/` (the Mac app), `web/` (the page, games and crew), `scripts/` (the text panels), `tests/` |
| Saves and their backup | `~/Library/Application Support/Deskbox/saves` |
| Weather place | `~/Library/Application Support/Deskbox/weather-place.txt` |

---

## 13. For building and checking (the technical side)

- **Build:** `./build.sh` in the Deskbox folder. It needs only Apple's
  command line tools, no admin password.
- **Self-test:** `build/Deskbox.app/Contents/MacOS/Deskbox --selftest` loads
  everything unseen, quits, and writes `selftest-report.json` in
  `~/Library/Application Support/Deskbox`: page loaded, no errors, all 18
  panels showing, a game opens and closes, the five setups and rearranging
  work, the lock-down holds, and a picture of the Settings window.
- **Checks:** `zsh tests/run.sh` runs about 5,500 checks without a browser:
  the column, games, crew and house (2,049), each newer game's own file
  (`tests/games/`), the same plain checks on every game (rows fit, every key
  and click is safe, pause and close, broken saves), and the layouts (33).
- **Making a game:** `MAKING_A_GAME.md` says how. Each game is one file in
  `web/arcade/games/` plus one file of checks.

---

## 14. Small known things

- One crew check sometimes fails (a figure randomly naps during it); it
  passes on the next run.
- Daily Maze is the tallest game at 28 rows; with it open the column
  reaches near the bottom of the screen.
- Word Breaker's word lists were written by hand and checked by eye; if a
  word seems odd, it can be changed in `web/arcade/games/word-breaker.js`.
